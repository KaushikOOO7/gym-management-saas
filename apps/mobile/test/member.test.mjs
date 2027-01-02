import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { randomUUID } from "node:crypto";
import { api, app, prisma, ownerFixture, memberFixture } from "../../api/test-support/fixture.js";
import { createMemberClient } from "../src/lib/client.ts";

let server, base, owner, fixture;
before(async () => {
    server = app.listen(0, "127.0.0.1");
    await new Promise(resolve => server.once("listening", resolve));
    base = "http://127.0.0.1:" + server.address().port;
    owner = await ownerFixture();
    fixture = await memberFixture(owner);
});
after(async () => {
    server.closeAllConnections();
    server.close();
    await prisma.$disconnect();
});

function storage() {
    const values = new Map();
    return {
        async getItemAsync(key) { return values.get(key) ?? null; },
        async setItemAsync(key, value) { values.set(key, value); },
        async deleteItemAsync(key) { values.delete(key); }
    };
}

test("rejects invalid input, owner credentials, wrong passwords and unauthenticated requests", async () => {
    const client = createMemberClient(base, storage());
    await assert.rejects(client.login("invalid", ""), /valid email/);
    await assert.rejects(client.login(owner.email, owner.password), /Invalid/);
    await assert.rejects(client.login(fixture.email, randomUUID()), /Invalid/);
    await assert.rejects(client.mobileFetch("/api/member-portal/me"), /Sign in/);
    assert.ok(await client.getMemberToken() === null);
});

test("a new client reads the stored login, real UPI instructions, verified receipt, pass and attendance", async () => {
    const store = storage();
    await createMemberClient(base, store).login(fixture.email, fixture.password);
    const { mobileFetch } = createMemberClient(base, store);
    const get = async route => (await mobileFetch("/api/member-portal/" + route)).data;
    const home = await get("me");
    assert.equal(home.member.id, fixture.member.id);
    assert.equal(home.membership.status, "PENDING");
    assert.equal(home.pendingPaymentsCount, 1);
    const [pending] = await get("payments");
    assert.ok(pending.upi.upiUri.startsWith("upi://pay?"));
    assert.equal(pending.upi.amount, "250.00");
    await api.post("/api/payments/" + pending.id + "/verify").set(owner.auth)
        .send({ transactionReference: randomUUID().replaceAll("-", "") }).expect(200);
    const [paid] = await get("payments");
    assert.ok(paid.status === "PAID" && paid.receipt.receiptNumber && !paid.upi);
    assert.equal((await get("me")).membership.status, "ACTIVE");
    const pass = await get("pass");
    assert.ok(pass.qrImageDataUrl.startsWith("data:image/png;base64,"));
    await api.post("/api/attendance/scan").set(owner.auth).send({ token: pass.token }).expect(201);
    assert.equal((await get("attendance")).length, 1);
    assert.equal((await get("me")).recentAttendance[0].method, "QR");
});

test("logout and expired sessions clear storage and notify navigation", async () => {
    const client = createMemberClient(base, storage());
    const changes = [];
    client.subscribe(value => changes.push(value));
    await client.login(fixture.email, fixture.password);
    await client.setMemberToken(null);
    assert.ok(await client.getMemberToken() === null);
    await client.setMemberToken(randomUUID());
    await assert.rejects(client.mobileFetch("/api/member-portal/me"), /Invalid authentication/);
    assert.ok(await client.getMemberToken() === null);
    assert.deepEqual(changes, [true, false, true, false]);
});

test("network failure is distinct from missing membership data and preserves the session", async () => {
    const client = createMemberClient("http://127.0.0.1:1", storage());
    await client.setMemberToken(randomUUID());
    await assert.rejects(client.mobileFetch("/api/member-portal/me"), /connection/);
    assert.ok(await client.getMemberToken());
});
