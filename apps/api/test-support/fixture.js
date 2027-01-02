import "./database.js";
import { randomUUID } from "node:crypto";
import request from "supertest";
import app from "../src/server.js";
import { prisma } from "../src/config/prisma.js";

export { app, prisma };
export const api = request(app);

export async function ownerFixture() {
    const password = randomUUID();
    const email = randomUUID() + "@example.test";
    const signup = await api.post("/api/auth/register-owner")
        .send({ ownerName: "Owner", gymName: randomUUID(), phone: "919999999999", email, password }).expect(201);
    const login = await api.post("/api/auth/login").send({ email, password }).expect(200);
    const auth = { Authorization: "Bearer " + login.body.data.token };
    return { ...signup.body.data, auth, email, password };
}

export async function memberFixture(owner) {
    const email = randomUUID() + "@example.test";
    const password = randomUUID();
    const member = (await api.post("/api/members").set(owner.auth)
        .send({ name: "Member " + randomUUID(), email, phone: "919999999991" }).expect(201)).body.data;
    await api.post("/api/members/" + member.id + "/login").set(owner.auth).send({ password }).expect(201);
    const plan = (await api.post("/api/membership-plans").set(owner.auth)
        .send({ name: "Month", duration: 1, price: 250 }).expect(201)).body.data;
    await api.put("/api/payment-settings").set(owner.auth)
        .send({ upiId: "fixture@okaxis", upiEnabled: true }).expect(200);
    const payment = (await api.post("/api/payments").set(owner.auth)
        .send({ memberId: member.id, planId: plan.id, paymentMethod: "UPI" }).expect(201)).body.data;
    return { email, password, member, payment, plan };
}
