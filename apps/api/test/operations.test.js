import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { api, app, ownerFixture, memberFixture, prisma } from "../test-support/fixture.js";
import { getTodayIndiaUtcDate, addDaysUtc } from "../src/utils/payment.helpers.js";
import { dispatchNotificationEvent } from "../src/services/notification.service.js";
import { executeWorkflow } from "../src/services/automation.service.js";
import { emitGymEvent } from "../src/services/events.service.js";

let a, b, f, memberAuth;
before(async () => {
    [a, b] = await Promise.all([ownerFixture(), ownerFixture()]);
    f = await memberFixture(a);
    const response = await api.post("/api/auth/member-login").send({ email: f.email, password: f.password }).expect(200);
    memberAuth = { Authorization: "Bearer " + response.body.data.token };
});
after(() => prisma.$disconnect());

test("separate login roles and current database permissions", async () => {
    await api.post("/api/auth/login").send({ email: f.email, password: f.password }).expect(401);
    await api.post("/api/auth/member-login").send({ email: a.email, password: a.password }).expect(401);
    await api.get("/api/events").set(memberAuth).expect(403);
    await api.get("/api/gyms/staff").set(memberAuth).expect(403);
    const staff = { role: "STAFF", name: "Desk", email: randomUUID() + "@example.test", password: randomUUID() };
    const account = (await api.post("/api/gyms/staff").set(a.auth).send(staff).expect(201)).body.data;
    assert.ok(!("password" in account));
    const login = await api.post("/api/auth/login").send({ email: staff.email, password: staff.password }).expect(200);
    const auth = { Authorization: "Bearer " + login.body.data.token };
    await api.get("/api/members").set(auth).expect(200);
    await api.get("/api/dashboard/reports/summary").set(auth).expect(403);
    const path = "/api/gyms/staff/" + account.id;
    await api.patch(path).set(b.auth).send({ role: "TRAINER" }).expect(404);
    await api.patch(path).set(a.auth).send({ role: "OWNER" }).expect(400);
    await api.patch(path).set(a.auth).send({ role: "TRAINER" }).expect(200);
    await api.get("/api/members").set(auth).expect(401);
});

test("tenant-scoped member, plan, staff, reports, search, payment and attendance queries", async () => {
    await api.get("/api/members/" + f.member.id).set(b.auth).expect(404);
    await api.patch("/api/members/" + f.member.id).set(b.auth).send({ name: "Changed" }).expect(404);
    await api.patch("/api/membership-plans/" + f.plan.id).set(b.auth).send({ price: 1 }).expect(404);
    await api.post("/api/memberships/assign").set(b.auth).send({ memberId: f.member.id, planId: f.plan.id }).expect(404);
    await api.post("/api/attendance/manual").set(b.auth).send({ memberId: f.member.id }).expect(404);
    for (const path of ["members", "memberships", "payments", "attendance", "gyms/staff", "gyms/audit-logs",
        "dashboard/overview", "dashboard/reports/summary", "dashboard/search?q=Member", "automations", "payment-settings"]) {
        const result = await api.get("/api/" + path).query({ gymId: a.gym.id }).set(b.auth).expect(200);
        assert.ok(!result.text.includes(f.member.id) && !result.text.includes(f.member.name) && !result.text.includes(a.gym.id), path);
    }
    const csv = await api.get("/api/dashboard/reports/payments.csv").set(b.auth).expect(200);
    assert.ok(!csv.text.includes(f.member.name));
    await api.get("/api/attendance?from=bad").set(b.auth).expect(400);
    await api.post("/api/members").set(b.auth).send({ gymId: a.gym.id, name: "X", phone: "9876543210" }).expect(400);
});

test("two-minute pass, ownership, pending gate, concurrent scans, replay, history and receipt", async () => {
    const other = (await api.post("/api/members").set(a.auth).send({ name: "Other", phone: "9876543210" }).expect(201)).body.data;
    await api.get("/api/attendance/qr-token/" + other.id).set(memberAuth).expect(404);
    const pass = (await api.get("/api/member-portal/pass").set(memberAuth).expect(200)).body.data;
    assert.ok(pass.qrImageDataUrl.startsWith("data:image/png;base64,"));
    assert.ok(Date.parse(pass.expiresAt) - Date.now() <= 120000);
    const scan = auth => api.post("/api/attendance/scan").set(auth).send({ token: pass.token });
    await scan(b.auth).expect(403);
    await scan(a.auth).expect(403);
    await api.post("/api/payments/" + f.payment.id + "/verify").set(a.auth)
        .send({ transactionReference: randomUUID().replaceAll("-", "") }).expect(200);
    const results = await Promise.all([scan(a.auth), scan(a.auth)]);
    assert.deepEqual(results.map(r => r.status).sort(), [201, 409]);
    await scan(a.auth).expect(409);
    const history = await api.get("/api/member-portal/attendance").set(memberAuth).expect(200);
    assert.equal(history.body.data.length, 1);
    assert.equal(history.body.data[0].method, "QR");
    assert.equal((await api.get("/api/attendance/analytics").set(a.auth).expect(200)).body.data.todayCount, 1);
    const payments = (await api.get("/api/member-portal/payments").set(memberAuth).expect(200)).body.data;
    assert.ok(payments[0].receipt.receiptNumber);
    assert.ok(!("providerMetadata" in payments[0]));
    const updates = await prisma.notificationEvent.findMany({ where: { gymId: a.gym.id, template: "PAYMENT_STATUS_UPDATE" } });
    assert.deepEqual(updates.map(e => e.payload.status).sort(), ["PAID", "PENDING"]);
});

test("manual entry requires a current membership, and assignment stays pending", async () => {
    const member = (await api.post("/api/members").set(b.auth).send({ name: "Future", phone: "9123456789" }).expect(201)).body.data;
    const plan = (await api.post("/api/membership-plans").set(b.auth).send({ name: "Annual", duration: 12, price: 500 }).expect(201)).body.data;
    const startDate = addDaysUtc(getTodayIndiaUtcDate(), 2).toISOString().slice(0, 10);
    const result = await api.post("/api/memberships/assign").set(b.auth).send({ memberId: member.id, planId: plan.id, startDate }).expect(201);
    assert.equal(result.body.data.payment.status, "PENDING");
    await api.post("/api/payments/" + result.body.data.payment.id + "/verify").set(b.auth)
        .send({ transactionReference: randomUUID().replaceAll("-", "") }).expect(200);
    await api.post("/api/attendance/manual").set(b.auth).send({ memberId: member.id }).expect(403);
});

test("expiry and daily report jobs deduplicate, obey pause, and isolate the outbox", async () => {
    const key = "MEMBERSHIP_EXPIRY_REMINDER";
    const today = getTodayIndiaUtcDate();
    await prisma.membership.update({ where: { id: f.payment.membershipId }, data: { endDate: addDaysUtc(today, 3) } });
    const run = () => api.post("/api/automations/" + key + "/run").set(a.auth);
    assert.equal((await run().expect(200)).body.data.execution.summary.queued, 1);
    assert.equal((await run().expect(200)).body.data.execution.summary.queued, 0);
    await api.put("/api/automations/" + key).set(a.auth).send({ enabled: false }).expect(200);
    await run().expect(409);
    const now = new Date(+today + 17 * 3600000);
    await executeWorkflow(a.gym.id, "DAILY_OWNER_REPORT", now, true);
    await executeWorkflow(a.gym.id, "DAILY_OWNER_REPORT", now, true);
    const reports = await prisma.notificationEvent.findMany({ where: { gymId: a.gym.id, template: "DAILY_OWNER_REPORT" } });
    assert.equal(reports.length, 1);
    assert.equal(reports[0].payload.visits, 1);
    await api.post("/api/notifications/" + reports[0].id + "/retry").set(b.auth).expect(404);
});

test("authenticated Sheets webhook retries with the same ID, concurrent dispatch claims once", async t => {
    const secret = randomUUID();
    const deliveries = [];
    const server = createServer(async (req, res) => {
        let data = "";
        for await (const chunk of req) data += chunk;
        if (req.headers["x-webhook-secret"] !== secret) return res.writeHead(401).end();
        deliveries.push({ key: req.headers["idempotency-key"], body: JSON.parse(data) });
        res.writeHead(deliveries.length === 1 ? 503 : 204).end();
    });
    await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
    t.after(() => { server.close(); process.env.SHEETS_WEBHOOK_URL = ""; process.env.SHEETS_WEBHOOK_SECRET = ""; });
    process.env.SHEETS_WEBHOOK_URL = "http://127.0.0.1:" + server.address().port;
    process.env.SHEETS_WEBHOOK_SECRET = secret;
    const event = await prisma.notificationEvent.findFirstOrThrow({ where: {
        gymId: a.gym.id, template: "GOOGLE_SHEETS_MEMBER", payload: { path: ["memberId"], equals: f.member.id }
    } });
    const dispatch = () => dispatchNotificationEvent(event.id, a.gym.id);
    assert.equal((await dispatch()).status, "PENDING");
    const pending = await prisma.notificationEvent.findUniqueOrThrow({ where: { id: event.id } });
    assert.ok(pending.nextAttemptAt > new Date() && pending.attempts === 1);
    await Promise.all([dispatch(), dispatch()]);
    assert.equal((await dispatch()).alreadySent, true);
    assert.deepEqual(deliveries.map(d => d.key), [event.id, event.id]);
    assert.equal(deliveries[0].body.gymId, a.gym.id);
});

test("SSE sends the authenticated gym's events only", async t => {
    const server = app.listen(0, "127.0.0.1");
    await new Promise(resolve => server.once("listening", resolve));
    t.after(() => { server.closeAllConnections(); server.close(); });
    const res = await fetch("http://127.0.0.1:" + server.address().port + "/api/events", {
        headers: a.auth, signal: AbortSignal.timeout(3000)
    });
    const reader = res.body.getReader();
    const read = async () => new TextDecoder().decode((await reader.read()).value);
    assert.match(await read(), /event: connected/);
    emitGymEvent(b.gym.id, "other", {});
    emitGymEvent(a.gym.id, "mine", {});
    const message = await read();
    assert.ok(message.includes("event: mine") && !message.includes("event: other"));
    await reader.cancel();
});

test("CORS allowlist and auth request limits", async t => {
    const local = await api.get("/api/health").set("Origin", "http://localhost:3000").expect(200);
    assert.equal(local.headers["access-control-allow-origin"], "http://localhost:3000");
    const foreign = await api.get("/api/health").set("Origin", "https://example.test").expect(200);
    assert.equal(foreign.headers["access-control-allow-origin"], undefined);
    process.env.TEST_RATE_LIMIT = "true";
    t.after(() => { delete process.env.TEST_RATE_LIMIT; });
    for (let n = 0; n < 30; n++) await api.get("/api/auth/missing").expect(404);
    await api.get("/api/auth/missing").expect(429);
});
