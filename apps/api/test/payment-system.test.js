import assert from "node:assert/strict";
import crypto from "node:crypto";
import { after, before, beforeEach, describe, it } from "node:test";
import jwt from "jsonwebtoken";
import Razorpay from "razorpay";
import request from "supertest";

import "../test-support/database.js";

process.env.JWT_SECRET = process.env.JWT_SECRET || "phase-6-test-secret-key-with-sufficient-length";
process.env.RAZORPAY_WEBHOOK_SECRET = "phase-6-test-webhook-secret";
let credentialRef, secondRef, accountId;
function configureTestAccounts() {
    credentialRef = unique("credential");
    secondRef = unique("second");
    accountId = unique("acc_test");
    process.env.RAZORPAY_ACCOUNTS_JSON = JSON.stringify({
        [credentialRef]: {
            keyId: "rzp_test_phase6",
            keySecret: "phase6-test-secret",
            accountId: accountId
        },
        [secondRef]: {
            keyId: "rzp_test_second",
            keySecret: "phase6-test-secret-2",
            accountId: unique("acc_second")
        }
    });
}
process.env.RAZORPAY_KEY_MODE = "test";

const { default: app } = await import("../src/server.js");
const { prisma } = await import("../src/config/prisma.js");
const {
    bindGymRazorpayAccount
} = await import("../src/services/gateway-account.service.js");

let counter = 0;

function unique(prefix) {
    counter += 1;
    return `${prefix}-${Date.now()}-${counter}`;
}

function tokenFor(user) {
    return jwt.sign(
        {
            sub: user.id,
            gymId: user.gymId,
            role: user.role
        },
        process.env.JWT_SECRET,
        { expiresIn: "1h" }
    );
}

function auth(user) {
    return { Authorization: `Bearer ${tokenFor(user)}` };
}

async function createGymFixture(label, options = {}) {
    const slug = unique(label);
    const gym = await prisma.gym.create({
        data: {
            name: options.name || `${label} Gym`,
            slug,
            email: `${slug}@example.com`,
            phone: "+919876543210"
        }
    });

    const owner = await prisma.user.create({
        data: {
            gymId: gym.id,
            name: `${label} Owner`,
            email: `${unique(`${label}-owner`)}@example.com`,
            password: "not-used-in-tests",
            role: "OWNER"
        }
    });

    const staff = await prisma.user.create({
        data: {
            gymId: gym.id,
            name: `${label} Staff`,
            email: `${unique(`${label}-staff`)}@example.com`,
            password: "not-used-in-tests",
            role: "STAFF"
        }
    });

    const member = await prisma.member.create({
        data: {
            gymId: gym.id,
            name: options.memberName || `${label} Member`,
            phone: `9${String(Date.now()).slice(-9)}${counter}`.slice(0, 10),
            email: `${unique(`${label}-member`)}@example.com`
        }
    });

    const plan = await prisma.membershipPlan.create({
        data: {
            gymId: gym.id,
            name: options.planName || "Monthly Plan",
            duration: 1,
            price: options.price ?? "1499.99"
        }
    });

    if (options.settings) {
        await prisma.paymentSettings.create({
            data: {
                gymId: gym.id,
                ...options.settings
            }
        });
    }

    return { gym, owner, staff, member, plan };
}

async function createPendingPayment(fixture, paymentMethod = "UPI") {
    const membership = await prisma.membership.create({
        data: {
            gymId: fixture.gym.id,
            memberId: fixture.member.id,
            planId: fixture.plan.id,
            startDate: new Date(Date.UTC(2026, 11, 27)),
            endDate: new Date(Date.UTC(2027, 0, 27)),
            status: "PENDING"
        }
    });

    const payment = await prisma.payment.create({
        data: {
            gymId: fixture.gym.id,
            membershipId: membership.id,
            amount: fixture.plan.price,
            status: "PENDING",
            paymentMethod,
            provider: paymentMethod === "RAZORPAY" ? "RAZORPAY" : null,
            providerAccountId: paymentMethod === "RAZORPAY" ? accountId : null,
            createdBy: fixture.owner.id
        }
    });

    return { membership, payment };
}

function signWebhook(rawBody) {
    return crypto
        .createHmac("sha256", process.env.RAZORPAY_WEBHOOK_SECRET)
        .update(rawBody)
        .digest("hex");
}

describe("Phase 6 real payment system", () => {
    before(async () => {
        await prisma.$connect();
    });

    beforeEach(async () => {
        configureTestAccounts();
    });

    after(async () => {
        await prisma.$disconnect();
    });

    describe("Payment settings", () => {
        it("rejects unauthenticated and unauthorized roles", async () => {
            const fixture = await createGymFixture("settings-auth");
            const memberUser = await prisma.user.create({
                data: {
                    gymId: fixture.gym.id,
                    name: "Member User",
                    email: `${unique("member-user")}@example.com`,
                    password: "unused",
                    role: "MEMBER"
                }
            });

            const anonymous = await request(app).get("/api/payment-settings");
            assert.equal(anonymous.status, 401);

            const forbidden = await request(app)
                .put("/api/payment-settings")
                .set(auth(memberUser))
                .send({ cashEnabled: false });
            assert.equal(forbidden.status, 403);
        });

        it("validates unknown fields, UPI IDs, QR URLs, and gateway enablement", async () => {
            const fixture = await createGymFixture("settings-validation");

            const unknownField = await request(app)
                .put("/api/payment-settings")
                .set(auth(fixture.owner))
                .send({ upiId: "gym@okaxis", providerVerified: true });
            assert.equal(unknownField.status, 400);
            assert.equal(unknownField.body.code, "VALIDATION_ERROR");

            const invalidUpi = await request(app)
                .put("/api/payment-settings")
                .set(auth(fixture.owner))
                .send({ upiId: "not-a-valid-upi" });
            assert.equal(invalidUpi.status, 400);
            assert.equal(invalidUpi.body.code, "INVALID_UPI_ID");

            const unsafeQr = await request(app)
                .put("/api/payment-settings")
                .set(auth(fixture.owner))
                .send({ qrImageUrl: "http://insecure.example/qr.png" });
            assert.equal(unsafeQr.status, 400);
            assert.equal(unsafeQr.body.code, "INVALID_QR_URL");

            const upiWithoutTarget = await request(app)
                .put("/api/payment-settings")
                .set(auth(fixture.owner))
                .send({ upiEnabled: true });
            assert.equal(upiWithoutTarget.status, 400);
            assert.equal(upiWithoutTarget.body.code, "UPI_CONFIGURATION_REQUIRED");

            const onlineWithoutGateway = await request(app)
                .put("/api/payment-settings")
                .set(auth(fixture.owner))
                .send({ onlineEnabled: true });
            assert.equal(onlineWithoutGateway.status, 400);
            assert.equal(onlineWithoutGateway.body.code, "GATEWAY_NOT_CONFIGURED");

            const valid = await request(app)
                .put("/api/payment-settings")
                .set(auth(fixture.owner))
                .send({
                    businessName: "Fixture Fitness",
                    upiId: "Fixture.Fitness@OKAXIS",
                    upiEnabled: true,
                    cashEnabled: true
                });
            assert.equal(valid.status, 200);
            assert.equal(valid.body.data.upiId, "fixture.fitness@okaxis");
            assert.equal(valid.body.data.providerVerified, false);
            assert.equal(JSON.stringify(valid.body).includes("providerCredentialRef"), false);
        });

        it("isolates settings by authenticated gym", async () => {
            const gymA = await createGymFixture("settings-tenant-a");
            const gymB = await createGymFixture("settings-tenant-b");

            await request(app)
                .put("/api/payment-settings")
                .set(auth(gymA.owner))
                .send({ businessName: "Gym A", upiId: "gyma@okaxis", upiEnabled: true });

            const response = await request(app)
                .get("/api/payment-settings")
                .set(auth(gymB.owner));

            assert.equal(response.status, 200);
            assert.equal(response.body.data.configured, false);
            assert.equal(response.body.data.upiId, null);
        });
    });

    describe("Payment creation, UPI QR, and tenant isolation", () => {
        it("derives amount from the plan, ignores client amount, and prevents duplicate active requests", async () => {
            const fixture = await createGymFixture("payment-create", {
                price: "1499.99",
                settings: {
                    businessName: "Fixture Fitness",
                    upiId: "fixture@okaxis",
                    upiEnabled: true,
                    cashEnabled: true
                }
            });

            const first = await request(app)
                .post("/api/payments")
                .set(auth(fixture.staff))
                .set("Idempotency-Key", "payment-request-0001")
                .send({
                    memberId: fixture.member.id,
                    planId: fixture.plan.id,
                    paymentMethod: "UPI",
                    amount: 1
                });
            assert.equal(first.status, 400);
            assert.equal(first.body.code, "UNKNOWN_FIELDS");

            const created = await request(app)
                .post("/api/payments")
                .set(auth(fixture.staff))
                .set("Idempotency-Key", "payment-request-0002")
                .send({
                    memberId: fixture.member.id,
                    planId: fixture.plan.id,
                    paymentMethod: "UPI"
                });
            assert.equal(created.status, 201);
            assert.equal(created.body.data.amount, "1499.99");
            assert.equal(created.body.data.status, "PENDING");
            assert.equal(created.body.data.upi.amount, "1499.99");
            assert.match(created.body.data.upi.upiUri, /^upi:\/\/pay\?/);
            assert.match(created.body.data.upi.upiUri, /pa=fixture%40okaxis/);
            assert.match(created.body.data.upi.upiUri, /am=1499\.99/);
            assert.match(created.body.data.upi.qrImageDataUrl, /^data:image\/png;base64,/);
            assert.equal(created.body.data.upi.manualVerificationRequired, true);

            const replay = await request(app)
                .post("/api/payments")
                .set(auth(fixture.staff))
                .set("Idempotency-Key", "payment-request-0002")
                .send({
                    memberId: fixture.member.id,
                    planId: fixture.plan.id,
                    paymentMethod: "UPI"
                });
            assert.equal(replay.status, 200);
            assert.equal(replay.body.data.id, created.body.data.id);

            const duplicate = await request(app)
                .post("/api/payments")
                .set(auth(fixture.staff))
                .set("Idempotency-Key", "payment-request-0003")
                .send({
                    memberId: fixture.member.id,
                    planId: fixture.plan.id,
                    paymentMethod: "UPI"
                });
            assert.equal(duplicate.status, 409);
            assert.equal(duplicate.body.code, "DUPLICATE_PENDING_PAYMENT");
        });

        it("rejects cross-gym member/plan access and cross-gym payment access", async () => {
            const gymA = await createGymFixture("tenant-payment-a", {
                settings: { upiId: "gyma@okaxis", upiEnabled: true }
            });
            const gymB = await createGymFixture("tenant-payment-b", {
                settings: { upiId: "gymb@okaxis", upiEnabled: true }
            });

            const wrongMember = await request(app)
                .post("/api/payments")
                .set(auth(gymA.owner))
                .send({
                    memberId: gymB.member.id,
                    planId: gymA.plan.id,
                    paymentMethod: "UPI"
                });
            assert.equal(wrongMember.status, 404);

            const wrongPlan = await request(app)
                .post("/api/payments")
                .set(auth(gymA.owner))
                .send({
                    memberId: gymA.member.id,
                    planId: gymB.plan.id,
                    paymentMethod: "UPI"
                });
            assert.equal(wrongPlan.status, 404);

            const { payment } = await createPendingPayment(gymB, "UPI");
            const crossGymView = await request(app)
                .get(`/api/payments/${payment.id}`)
                .set(auth(gymA.owner));
            assert.equal(crossGymView.status, 404);

            const crossGymVerify = await request(app)
                .post(`/api/payments/${payment.id}/verify`)
                .set(auth(gymA.owner))
                .send({ transactionReference: "UTR12345678" });
            assert.equal(crossGymVerify.status, 404);
        });
    });

    describe("Manual verification, finalization, receipts, and concurrency", () => {
        it("requires authorized staff and a valid unique UTR", async () => {
            const fixture = await createGymFixture("verify-auth");
            const memberUser = await prisma.user.create({
                data: {
                    gymId: fixture.gym.id,
                    name: "Ordinary Member",
                    email: `${unique("ordinary")}@example.com`,
                    password: "unused",
                    role: "MEMBER"
                }
            });
            const { payment } = await createPendingPayment(fixture, "UPI");

            const forbidden = await request(app)
                .post(`/api/payments/${payment.id}/verify`)
                .set(auth(memberUser))
                .send({ transactionReference: "UTR12345678" });
            assert.equal(forbidden.status, 403);

            const invalidUtr = await request(app)
                .post(`/api/payments/${payment.id}/verify`)
                .set(auth(fixture.owner))
                .send({ transactionReference: "bad" });
            assert.equal(invalidUtr.status, 400);

            const verified = await request(app)
                .post(`/api/payments/${payment.id}/verify`)
                .set(auth(fixture.owner))
                .send({ transactionReference: "UTR12345678" });
            assert.equal(verified.status, 200);
            assert.equal(verified.body.data.payment.status, "PAID");
            assert.equal(verified.body.data.membership.status, "ACTIVE");
            assert.ok(verified.body.data.receipt.id);

            const second = await createPendingPayment(fixture, "CASH");
            const duplicateUtr = await request(app)
                .post(`/api/payments/${second.payment.id}/verify`)
                .set(auth(fixture.owner))
                .send({ transactionReference: "utr-1234-5678" });
            assert.equal(duplicateUtr.status, 409);
        });

        it("activates membership, creates exactly one receipt, and is safe under concurrent verification", async () => {
            const fixture = await createGymFixture("verify-concurrency");
            const { payment } = await createPendingPayment(fixture, "UPI");

            const [first, second] = await Promise.all([
                request(app)
                    .post(`/api/payments/${payment.id}/verify`)
                    .set(auth(fixture.owner))
                    .send({ transactionReference: "UTR99998888" }),
                request(app)
                    .post(`/api/payments/${payment.id}/verify`)
                    .set(auth(fixture.owner))
                    .send({ transactionReference: "UTR99998888" })
            ]);

            const statuses = [first.status, second.status].sort();
            assert.equal(statuses[0], 200);
            assert.ok([200, 409].includes(statuses[1]));

            const receiptCount = await prisma.receipt.count({
                where: { paymentId: payment.id }
            });
            assert.equal(receiptCount, 1);

            const notificationCount = await prisma.notificationEvent.count({
                where: { paymentId: payment.id }
            });
            assert.equal(notificationCount, 1);

            const savedPayment = await prisma.payment.findUnique({
                where: { id: payment.id }
            });
            assert.equal(savedPayment.status, "PAID");
            assert.ok(savedPayment.verifiedBy);
            assert.ok(savedPayment.verifiedAt);
            assert.equal(savedPayment.verificationMethod, "MANUAL_VERIFICATION");

            const pdf = await request(app)
                .get(`/api/receipts/${first.body.data?.receipt?.id || second.body.data?.receipt?.id}/pdf`)
                .set(auth(fixture.owner));
            assert.equal(pdf.status, 200);
            assert.match(pdf.headers["content-type"], /application\/pdf/);
            assert.equal(pdf.body.subarray(0, 4).toString(), "%PDF");

            const crossGym = await createGymFixture("receipt-cross-gym");
            const receiptId = (first.body.data?.receipt?.id || second.body.data?.receipt?.id);
            const crossGymReceipt = await request(app)
                .get(`/api/receipts/${receiptId}`)
                .set(auth(crossGym.owner));
            assert.equal(crossGymReceipt.status, 404);
        });

        it("keeps pending payments inactive, supports rejection audit, and does not create receipts", async () => {
            const fixture = await createGymFixture("pending-inactive");
            const { payment, membership } = await createPendingPayment(fixture, "UPI");

            const pendingMembership = await prisma.membership.findUnique({
                where: { id: membership.id }
            });
            assert.equal(pendingMembership.status, "PENDING");

            const rejected = await request(app)
                .post(`/api/payments/${payment.id}/reject`)
                .set(auth(fixture.owner))
                .send({ reason: "UTR did not match bank statement." });
            assert.equal(rejected.status, 200);
            assert.equal(rejected.body.data.status, "FAILED");
            assert.equal(rejected.body.data.receipt, null);

            const audits = await prisma.paymentAudit.findMany({
                where: { paymentId: payment.id }
            });
            assert.equal(audits.length, 1);
            assert.equal(audits[0].action, "PAYMENT_REJECTED");
        });

        it("cancels only pending payments and rejects invalid transitions", async () => {
            const fixture = await createGymFixture("cancel-payment");
            const { payment } = await createPendingPayment(fixture, "CASH");

            const cancelled = await request(app)
                .post(`/api/payments/${payment.id}/cancel`)
                .set(auth(fixture.owner))
                .send({});
            assert.equal(cancelled.status, 200);
            assert.equal(cancelled.body.data.status, "CANCELLED");

            const verifyCancelled = await request(app)
                .post(`/api/payments/${payment.id}/verify`)
                .set(auth(fixture.owner))
                .send({ transactionReference: "UTR55556666" });
            assert.equal(verifyCancelled.status, 409);
        });
    });

    describe("Razorpay webhook security and idempotency", () => {
        it("binds one Razorpay account per gym and creates a server-priced order", async () => {
            const gymA = await createGymFixture("razorpay-order-a", {
                price: "2000.00"
            });
            const gymB = await createGymFixture("razorpay-order-b", {
                price: "2500.00"
            });

            await bindGymRazorpayAccount({
                gymId: gymA.gym.id,
                credentialRef: credentialRef
            });

            await assert.rejects(
                bindGymRazorpayAccount({
                    gymId: gymB.gym.id,
                    credentialRef: credentialRef
                }),
                error => error.code === "GATEWAY_ACCOUNT_ALREADY_BOUND"
            );

            await bindGymRazorpayAccount({
                gymId: gymB.gym.id,
                credentialRef: secondRef
            });

            const originalPost = Razorpay.prototype.addResources;
            let capturedOrderRequest = null;
            Razorpay.prototype.addResources = function mockAddResources() {
                this.orders = {
                    create: async requestBody => {
                        capturedOrderRequest = requestBody;
                        return {
                            id: "order_mock_phase6",
                            amount: requestBody.amount,
                            currency: requestBody.currency,
                            status: "created"
                        };
                    }
                };
            };

            try {
                const response = await request(app)
                    .post("/api/payments")
                    .set(auth(gymA.owner))
                    .set("Idempotency-Key", "razorpay-order-0001")
                    .send({
                        memberId: gymA.member.id,
                        planId: gymA.plan.id,
                        paymentMethod: "RAZORPAY"
                    });

                assert.equal(response.status, 201);
                assert.equal(capturedOrderRequest.amount, 200000);
                assert.equal(capturedOrderRequest.currency, "INR");
                assert.equal(response.body.data.providerOrderId, "order_mock_phase6");
                assert.equal(response.body.data.providerAccountId, accountId);
                assert.equal(response.body.data.razorpay.keyId, "rzp_test_phase6");
                assert.equal(JSON.stringify(response.body).includes("phase6-test-secret"), false);

                const orderFailure = await request(app)
                    .post(`/api/payments/${response.body.data.id}/verify`)
                    .set(auth(gymA.owner))
                    .send({ transactionReference: "UTR12345678" });
                assert.equal(orderFailure.status, 409);
                assert.equal(orderFailure.body.code, "WEBHOOK_VERIFICATION_REQUIRED");
            } finally {
                Razorpay.prototype.addResources = originalPost;
            }
        });

        it("keeps a failed gateway order retryable with the same idempotency key", async () => {
            const gym = await createGymFixture("razorpay-order-retry", {
                price: "1000.00"
            });
            await bindGymRazorpayAccount({
                gymId: gym.gym.id,
                credentialRef: credentialRef
            });

            const originalAddResources = Razorpay.prototype.addResources;
            let attempts = 0;
            Razorpay.prototype.addResources = function mockAddResources() {
                this.orders = {
                    create: async requestBody => {
                        attempts += 1;

                        if (attempts === 1) {
                            const error = new Error("Provider unavailable");
                            error.statusCode = 503;
                            throw error;
                        }

                        return {
                            id: "order_retry_success",
                            amount: requestBody.amount,
                            currency: requestBody.currency,
                            status: "created"
                        };
                    }
                };
            };

            try {
                const payload = {
                    memberId: gym.member.id,
                    planId: gym.plan.id,
                    paymentMethod: "RAZORPAY"
                };
                const first = await request(app)
                    .post("/api/payments")
                    .set(auth(gym.owner))
                    .set("Idempotency-Key", "razorpay-retry-0001")
                    .send(payload);
                assert.equal(first.status, 502);
                assert.equal(first.body.code, "GATEWAY_ORDER_FAILED");

                const retry = await request(app)
                    .post("/api/payments")
                    .set(auth(gym.owner))
                    .set("Idempotency-Key", "razorpay-retry-0001")
                    .send(payload);
                assert.equal(retry.status, 200);
                assert.equal(retry.body.data.providerOrderId, "order_retry_success");
                assert.equal(await prisma.payment.count({ where: { gymId: gym.gym.id } }), 1);
            } finally {
                Razorpay.prototype.addResources = originalAddResources;
            }
        });

        async function createRazorpayPaymentFixture() {
            const fixture = await createGymFixture("razorpay-webhook", {
                price: "2000.00",
                settings: {
                    provider: "RAZORPAY",
                    providerAccountId: accountId,
                    providerCredentialRef: credentialRef,
                    providerVerified: true,
                    providerVerifiedAt: new Date(),
                    onlineEnabled: true
                }
            });
            const { payment, membership } = await createPendingPayment(fixture, "RAZORPAY");
            const orderId = `order_${unique("test")}`;
            const providerPaymentId = `pay_${unique("test")}`;

            await prisma.payment.update({
                where: { id: payment.id },
                data: {
                    providerOrderId: orderId,
                    providerAccountId: accountId
                }
            });

            return {
                fixture,
                payment,
                membership,
                orderId,
                providerPaymentId
            };
        }

        it("rejects invalid signatures and preserves raw JSON body", async () => {
            const { orderId, providerPaymentId } = await createRazorpayPaymentFixture();
            const rawBody = Buffer.from(JSON.stringify({
                id: "evt_invalid_sig",
                event: "payment.captured",
                payload: {
                    payment: {
                        entity: {
                            id: providerPaymentId,
                            order_id: orderId,
                            amount: 200000,
                            currency: "INR",
                            status: "captured",
                            account_id: accountId,
                            created_at: 1790000000
                        }
                    }
                }
            }));

            const response = await request(app)
                .post("/api/webhooks/razorpay")
                .set("Content-Type", "application/json")
                .set("x-razorpay-signature", "0".repeat(64))
                .send(rawBody.toString("utf8"));

            assert.equal(response.status, 401);
            assert.equal(response.body.code, "INVALID_WEBHOOK_SIGNATURE");
        });

        it("verifies signature, validates amount/order, and finalizes idempotently", async () => {
            const {
                fixture,
                payment,
                orderId,
                providerPaymentId
            } = await createRazorpayPaymentFixture();
            const eventId = unique("evt_captured");
            const rawBody = Buffer.from(JSON.stringify({
                id: eventId,
                event: "payment.captured",
                payload: {
                    payment: {
                        entity: {
                            id: providerPaymentId,
                            order_id: orderId,
                            amount: 200000,
                            currency: "INR",
                            status: "captured",
                            account_id: accountId,
                            created_at: 1790000000
                        }
                    }
                }
            }));
            const signature = signWebhook(rawBody);

            const first = await request(app)
                .post("/api/webhooks/razorpay")
                .set("Content-Type", "application/json")
                .set("x-razorpay-signature", signature)
                .send(rawBody.toString("utf8"));
            assert.equal(first.status, 200);
            assert.equal(first.body.data.processed, true);

            const second = await request(app)
                .post("/api/webhooks/razorpay")
                .set("Content-Type", "application/json")
                .set("x-razorpay-signature", signature)
                .send(rawBody.toString("utf8"));
            assert.equal(second.status, 200);
            assert.equal(second.body.data.duplicate, true);

            const savedPayment = await prisma.payment.findUnique({
                where: { id: payment.id }
            });
            assert.equal(savedPayment.status, "PAID");
            assert.equal(savedPayment.providerPaymentId, providerPaymentId);
            assert.equal(savedPayment.verificationMethod, "RAZORPAY_WEBHOOK");
            assert.equal(await prisma.receipt.count({ where: { paymentId: payment.id } }), 1);
            assert.equal(await prisma.membership.count({
                where: { memberId: fixture.member.id, status: "ACTIVE" }
            }), 1);
            assert.equal(await prisma.webhookEvent.count({ where: { eventId } }), 1);
        });

        it("ties each signed event to its account, capture status and original payload", async () => {
            const { orderId, providerPaymentId, payment } = await createRazorpayPaymentFixture();
            const eventId = unique("evt_binding");
            const deliver = (id, account, status) => {
                const bytes = Buffer.from(JSON.stringify({ id, event: "payment.captured", account_id: account,
                    payload: { payment: { entity: { id: providerPaymentId, order_id: orderId,
                        amount: 200000, currency: "INR", status } } } }));
                return request(app).post("/api/webhooks/razorpay").set("Content-Type", "application/json")
                    .set("x-razorpay-signature", signWebhook(bytes)).send(bytes.toString());
            };
            await deliver(unique("evt_wrong"), unique("other"), "captured").expect(404);
            await deliver(eventId, accountId, "authorized").expect(409);
            await deliver(eventId, accountId, "captured").expect(409);
            const saved = await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } });
            assert.equal(saved.status, "PENDING");
        });

        it("rejects duplicate manual verification with a conflict", async () => {
            const fixture = await createGymFixture("duplicate-manual-verify");
            const { payment } = await createPendingPayment(fixture, "UPI");

            const first = await request(app)
                .post(`/api/payments/${payment.id}/verify`)
                .set(auth(fixture.owner))
                .send({ transactionReference: "UTR44445555" });
            assert.equal(first.status, 200);

            const second = await request(app)
                .post(`/api/payments/${payment.id}/verify`)
                .set(auth(fixture.owner))
                .send({ transactionReference: "UTR44445555" });
            assert.equal(second.status, 409);
            assert.equal(second.body.code, "PAYMENT_ALREADY_VERIFIED");
        });

        it("rejects amount mismatches and records failure events without activating membership", async () => {
            const {
                payment,
                membership,
                orderId,
                providerPaymentId
            } = await createRazorpayPaymentFixture();
            const mismatchBody = Buffer.from(JSON.stringify({
                id: unique("evt_mismatch"),
                event: "payment.captured",
                payload: {
                    payment: {
                        entity: {
                            id: providerPaymentId,
                            order_id: orderId,
                            amount: 199900,
                            currency: "INR",
                            status: "captured",
                            account_id: accountId
                        }
                    }
                }
            }));

            const mismatch = await request(app)
                .post("/api/webhooks/razorpay")
                .set("Content-Type", "application/json")
                .set("x-razorpay-signature", signWebhook(mismatchBody))
                .send(mismatchBody.toString("utf8"));
            assert.equal(mismatch.status, 409);
            assert.equal(mismatch.body.code, "AMOUNT_MISMATCH");

            const failureBody = Buffer.from(JSON.stringify({
                id: unique("evt_failed"),
                event: "payment.failed",
                payload: {
                    payment: {
                        entity: {
                            id: providerPaymentId,
                            order_id: orderId,
                            amount: 200000,
                            currency: "INR",
                            status: "failed",
                            account_id: accountId,
                            error_description: "Insufficient funds"
                        }
                    }
                }
            }));

            const failure = await request(app)
                .post("/api/webhooks/razorpay")
                .set("Content-Type", "application/json")
                .set("x-razorpay-signature", signWebhook(failureBody))
                .send(failureBody.toString("utf8"));
            assert.equal(failure.status, 200);

            const savedPayment = await prisma.payment.findUnique({ where: { id: payment.id } });
            const savedMembership = await prisma.membership.findUnique({ where: { id: membership.id } });
            assert.equal(savedPayment.status, "FAILED");
            assert.equal(savedMembership.status, "CANCELLED");
            assert.equal(await prisma.receipt.count({ where: { paymentId: payment.id } }), 0);
        });

        it("leaves notifications pending and reports unconfigured provider without faking delivery", async () => {
            const fixture = await createGymFixture("notification-unconfigured");
            const { payment } = await createPendingPayment(fixture, "UPI");
            delete process.env.WHATSAPP_PROVIDER;

            const verified = await request(app)
                .post(`/api/payments/${payment.id}/verify`)
                .set(auth(fixture.owner))
                .send({ transactionReference: "UTR77778888" });
            assert.equal(verified.status, 200);

            const event = await prisma.notificationEvent.findFirst({
                where: { paymentId: payment.id }
            });
            assert.equal(event.status, "PENDING");
            assert.equal(event.payload.memberName, fixture.member.name);
            assert.equal(event.payload.receiptNumber, verified.body.data.receipt.receiptNumber);

            const dispatch = await request(app)
                .post(`/api/notifications/${event.id}/retry`)
                .set(auth(fixture.owner));
            assert.equal(dispatch.status, 200);
            assert.equal(dispatch.body.data.configured, false);
            assert.equal(dispatch.body.data.status, "PENDING");

            const unchanged = await prisma.notificationEvent.findUnique({ where: { id: event.id } });
            assert.equal(unchanged.status, "PENDING");
            assert.equal(unchanged.attempts, 0);
        });
    });
});
