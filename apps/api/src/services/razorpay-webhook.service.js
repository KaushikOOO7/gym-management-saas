import { paymentChanged } from "../services/automation.service.js";
import crypto from "node:crypto";
import { prisma } from "../config/prisma.js";
import { HttpError } from "../utils/http-error.js";
import { decimalToPaise } from "../utils/money.js";
import { hashPayload } from "../utils/payment.helpers.js";
import { finalizePaymentSuccess } from "./payment-finalization.service.js";
import { scheduleNotificationDispatch } from "./notification.service.js";

const SUCCESS_EVENTS = new Set(["payment.captured", "order.paid"]);
const FAILURE_EVENTS = new Set(["payment.failed"]);
const IGNORED_EVENTS = new Set(["payment.authorized"]);

function verifySignature(rawBody, signature, secret) {
    if (!secret || secret.length < 16) {
        throw new HttpError(
            503,
            "Razorpay webhook secret is not configured.",
            "WEBHOOK_NOT_CONFIGURED"
        );
    }

    if (!signature || typeof signature !== "string") {
        throw new HttpError(401, "Missing Razorpay webhook signature.", "INVALID_WEBHOOK_SIGNATURE");
    }

    const expected = crypto
        .createHmac("sha256", secret)
        .update(rawBody)
        .digest("hex");
    const provided = signature.trim().toLowerCase();

    if (!/^[a-f0-9]{64}$/.test(provided)) {
        throw new HttpError(401, "Invalid Razorpay webhook signature.", "INVALID_WEBHOOK_SIGNATURE");
    }

    const valid = crypto.timingSafeEqual(
        Buffer.from(expected, "utf8"),
        Buffer.from(provided, "utf8")
    );

    if (!valid) {
        throw new HttpError(401, "Invalid Razorpay webhook signature.", "INVALID_WEBHOOK_SIGNATURE");
    }
}

function parseWebhookPayload(rawBody) {
    try {
        const parsed = JSON.parse(rawBody.toString("utf8"));

        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
            throw new Error("Payload is not an object");
        }

        return parsed;
    } catch {
        throw new HttpError(400, "Invalid Razorpay webhook JSON payload.", "INVALID_WEBHOOK_PAYLOAD");
    }
}

function extractPaymentEntity(payload) {
    return payload?.payload?.payment?.entity
        || payload?.payload?.order?.entity?.payment
        || null;
}

function extractOrderEntity(payload) {
    return payload?.payload?.order?.entity
        || payload?.payload?.payment?.entity?.order
        || null;
}

function getEventIdentifier(payload, headers) {
    const eventId = payload?.id
        || payload?.event_id
        || headers["x-razorpay-event-id"]
        || null;

    if (typeof eventId !== "string" || !eventId.trim()) {
        return null;
    }

    return eventId.trim();
}

async function recordWebhookEvent({ eventId, eventType, payloadHash }) {
    try {
        await prisma.webhookEvent.create({
            data: {
                provider: "RAZORPAY",
                eventId,
                eventType,
                status: "PROCESSING",
                payloadHash
            }
        });
        return null; // This request owns the newly inserted event.
    } catch (error) {
        if (error?.code !== "P2002") {
            throw error;
        }

        return prisma.webhookEvent.findUnique({
            where: {
                provider_eventId: {
                    provider: "RAZORPAY",
                    eventId
                }
            }
        });
    }
}

async function markEventFailed(eventId, errorMessage, paymentId = null, gymId = null) {
    await prisma.webhookEvent.update({
        where: {
            provider_eventId: {
                provider: "RAZORPAY",
                eventId
            }
        },
        data: {
            status: "FAILED",
            errorMessage: String(errorMessage || "Webhook processing failed.").slice(0, 500),
            paymentId,
            gymId,
            processedAt: new Date()
        }
    });
}

async function processSuccessEvent({
    eventId,
    eventType,
    payload,
    paymentEntity,
    orderEntity
}) {
    const orderId = paymentEntity?.order_id
        || orderEntity?.id
        || payload?.payload?.order?.entity?.id
        || null;
    const providerPaymentId = paymentEntity?.id
        || payload?.payload?.payment?.entity?.id
        || null;

    if (!orderId || !providerPaymentId) {
        throw new HttpError(
            400,
            "Razorpay webhook does not contain a complete payment and order reference.",
            "WEBHOOK_REFERENCE_MISSING"
        );
    }

    const account = webhookAccount(payload, paymentEntity);
    if (paymentEntity.status !== "captured" || paymentEntity.captured === false
        || (orderEntity?.id && orderEntity.id !== orderId)) {
        throw new HttpError(409, "Expected a captured payment for this order.", "INVALID_CAPTURE");
    }
    const payment = await prisma.payment.findFirst({
        where: { provider: "RAZORPAY", providerAccountId: account, providerOrderId: orderId },
        include: {
            gym: true,
            membership: {
                include: { member: true, plan: true }
            },
            receipt: true
        }
    });

    if (!payment) {
        throw new HttpError(404, "No payment is associated with this Razorpay order.", "PAYMENT_NOT_FOUND");
    }

    if (payment.gymId !== payment.gym.id || payment.membership.gymId !== payment.gymId) {
        throw new HttpError(409, "Payment tenant association is invalid.", "TENANT_MISMATCH");
    }

    if (payment.providerOrderId !== orderId) {
        throw new HttpError(409, "Razorpay order does not match the stored payment.", "ORDER_MISMATCH");
    }

    if (payment.providerPaymentId && payment.providerPaymentId !== providerPaymentId) {
        throw new HttpError(
            409,
            "Razorpay payment ID does not match the stored payment.",
            "PAYMENT_REFERENCE_MISMATCH"
        );
    }

    const expectedAmount = decimalToPaise(payment.amount);
    const providerAmount = Number(
        paymentEntity?.amount
        ?? orderEntity?.amount_paid
        ?? orderEntity?.amount
    );
    const providerCurrency = paymentEntity?.currency || orderEntity?.currency;

    if (!Number.isInteger(providerAmount) || providerAmount !== expectedAmount) {
        throw new HttpError(409, "Razorpay payment amount does not match the server amount.", "AMOUNT_MISMATCH");
    }

    if (providerCurrency !== "INR" || (payment.currency || "INR") !== "INR") {
        throw new HttpError(409, "Razorpay payment currency does not match.", "CURRENCY_MISMATCH");
    }

    if (payment.status === "PAID") {
        let receipt = await prisma.receipt.findUnique({
            where: { paymentId: payment.id }
        });

        if (!receipt) {
            receipt = await prisma.receipt.create({
                data: {
                    gymId: payment.gymId,
                    paymentId: payment.id,
                    receiptNumber: `RCPT-${payment.gymId.replace(/[^A-Za-z0-9]/g, "").slice(0, 8).toUpperCase()}-${payment.id.replace(/[^A-Za-z0-9]/g, "").slice(0, 12).toUpperCase()}`,
                    issuedAt: payment.paidAt || payment.createdAt
                }
            });
        }

        await prisma.webhookEvent.update({
            where: {
                provider_eventId: { provider: "RAZORPAY", eventId }
            },
            data: {
                status: "PROCESSED",
                gymId: payment.gymId,
                paymentId: payment.id,
                processedAt: new Date()
            }
        });

        return { processed: true, duplicate: true, paymentId: payment.id, gymId: payment.gymId };
    }

    if (payment.status !== "PENDING") {
        throw new HttpError(
            409,
            `Payment in ${payment.status} state cannot be finalized by this webhook.`,
            "INVALID_PAYMENT_STATE"
        );
    }

    const paidAt = paymentEntity?.created_at
        ? new Date(Number(paymentEntity.created_at) * 1000)
        : new Date();

    if (Number.isNaN(paidAt.getTime())) {
        throw new HttpError(400, "Razorpay payment timestamp is invalid.", "INVALID_PAYMENT_TIMESTAMP");
    }

    const result = await prisma.$transaction(async (tx) => {
        const finalized = await finalizePaymentSuccess(tx, {
            gymId: payment.gymId,
            paymentId: payment.id,
            transactionReference: providerPaymentId,
            verificationMethod: "RAZORPAY_WEBHOOK",
            verifiedBy: null,
            providerPaymentId,
            providerStatus: paymentEntity?.status || "captured",
            providerMetadata: {
                eventId,
                eventType,
                orderId,
                paymentId: providerPaymentId,
                amount: providerAmount,
                currency: providerCurrency
            },
            paidAt,
            auditActorId: null
        });

        await tx.webhookEvent.update({
            where: {
                provider_eventId: { provider: "RAZORPAY", eventId }
            },
            data: {
                status: "PROCESSED",
                gymId: payment.gymId,
                paymentId: payment.id,
                processedAt: new Date()
            }
        });

        return finalized;
    }, {
        isolationLevel: "Serializable"
    });

    if (!result.alreadyProcessed) {
        scheduleNotificationDispatch(result.notificationEvent?.id);
    }

    return {
        processed: true,
        duplicate: result.alreadyProcessed,
        paymentId: payment.id,
        gymId: payment.gymId
    };
}

function webhookAccount(payload, entity) {
    const account = payload.account_id || entity?.account_id;
    if (typeof account !== "string" || !account.trim()
        || (entity?.account_id && entity.account_id !== account)) {
        throw new HttpError(409, "Missing or inconsistent gateway account.", "ACCOUNT_MISMATCH");
    }
    return account;
}

async function processFailureEvent({ eventId, paymentEntity, payload }) {
    const orderId = paymentEntity?.order_id;
    const providerPaymentId = paymentEntity?.id;
    if (!orderId || !providerPaymentId || paymentEntity.status !== "failed") {
        throw new HttpError(400, "Expected a failed payment and order.", "INVALID_FAILURE_EVENT");
    }
    const payment = await prisma.payment.findFirst({
        where: {
            provider: "RAZORPAY",
            providerAccountId: webhookAccount(payload, paymentEntity),
            providerOrderId: orderId
        },
        include: { membership: true }
    });
    if (!payment || payment.membership.gymId !== payment.gymId) {
        throw new HttpError(404, "No matching gateway payment.", "PAYMENT_NOT_FOUND");
    }
    if (payment.status === "PENDING" && payment.providerPaymentId && payment.providerPaymentId !== providerPaymentId) {
        throw new HttpError(409, "Payment reference mismatch.", "PAYMENT_REFERENCE_MISMATCH");
    }

    if (paymentEntity?.amount !== undefined) {
        const providerAmount = Number(paymentEntity.amount);

        if (
            !Number.isInteger(providerAmount)
            || providerAmount !== decimalToPaise(payment.amount)
        ) {
            throw new HttpError(
                409,
                "Razorpay failure event amount does not match the server amount.",
                "AMOUNT_MISMATCH"
            );
        }
    }

    if (
        paymentEntity?.currency
        && paymentEntity.currency !== (payment.currency || "INR")
    ) {
        throw new HttpError(
            409,
            "Razorpay failure event currency does not match.",
            "CURRENCY_MISMATCH"
        );
    }

    const failureReason = paymentEntity?.error_description
        || paymentEntity?.error_reason
        || "Razorpay reported payment failure.";

    await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`
            SELECT "id"
            FROM "Payment"
            WHERE "id" = ${payment.id}
              AND "gymId" = ${payment.gymId}
            FOR UPDATE
        `;

        const current = await tx.payment.findUnique({ where: { id: payment.id } });

        if (current && current.status === "PENDING") {
            await tx.payment.update({
                where: { id: payment.id },
                data: {
                    status: "FAILED",
                    failureReason: String(failureReason).slice(0, 500),
                    providerPaymentId: providerPaymentId || current.providerPaymentId,
                    providerStatus: paymentEntity?.status || "failed",
                    providerMetadata: {
                        eventId,
                        orderId,
                        paymentId: providerPaymentId,
                        reason: String(failureReason).slice(0, 200)
                    }
                }
            });

            if (payment.membership.status === "PENDING") {
                await tx.membership.update({
                    where: { id: payment.membership.id },
                    data: { status: "CANCELLED" }
                });
            }

            await paymentChanged(tx, payment.id);
            await tx.paymentAudit.create({
                data: {
                    gymId: payment.gymId,
                    paymentId: payment.id,
                    action: "PROVIDER_PAYMENT_FAILED",
                    details: {
                        eventId,
                        reason: String(failureReason).slice(0, 500)
                    }
                }
            });
        }

        await tx.webhookEvent.update({
            where: {
                provider_eventId: { provider: "RAZORPAY", eventId }
            },
            data: {
                status: "PROCESSED",
                gymId: payment.gymId,
                paymentId: payment.id,
                processedAt: new Date()
            }
        });
    }, {
        isolationLevel: "Serializable"
    });

    return { processed: true, paymentId: payment.id, gymId: payment.gymId };
}

export async function handleRazorpayWebhook({ rawBody, signature, headers = {} }) {
    if (!Buffer.isBuffer(rawBody) || rawBody.length === 0) {
        throw new HttpError(400, "Raw Razorpay webhook body is required.", "RAW_BODY_REQUIRED");
    }

    verifySignature(rawBody, signature, process.env.RAZORPAY_WEBHOOK_SECRET);

    const payload = parseWebhookPayload(rawBody);
    const eventType = typeof payload.event === "string" ? payload.event : "";
    const eventId = getEventIdentifier(payload, headers);

    if (!eventType) {
        throw new HttpError(400, "Razorpay webhook event type is missing.", "WEBHOOK_EVENT_MISSING");
    }

    if (!eventId) {
        throw new HttpError(400, "Razorpay webhook event ID is missing.", "WEBHOOK_EVENT_ID_MISSING");
    }

    const existingEvent = await recordWebhookEvent({
        eventId,
        eventType,
        payloadHash: hashPayload(rawBody)
    });

    if (existingEvent && existingEvent.payloadHash !== hashPayload(rawBody)) {
        throw new HttpError(409, "Webhook event ID already used for another payload.", "EVENT_CONFLICT");
    }
    if (existingEvent?.status === "PROCESSED") {
        return {
            success: true,
            message: "Webhook event already processed.",
            data: { eventId, duplicate: true }
        };
    }

    if (existingEvent) {
        // Reclaim failed or abandoned work once, even under concurrent retries.
        const claimed = await prisma.webhookEvent.updateMany({
            where: {
                id: existingEvent.id,
                OR: [
                    { status: "FAILED" },
                    { status: "PROCESSING", receivedAt: { lte: new Date(Date.now() - 300_000) } }
                ]
            },
            data: { status: "PROCESSING", receivedAt: new Date(), processedAt: null, errorMessage: null }
        });
        if (!claimed.count) {
            return { success: true, data: { eventId, duplicate: true, processing: true } };
        }
    }

    try {
        if (IGNORED_EVENTS.has(eventType)) {
            await prisma.webhookEvent.update({
                where: { provider_eventId: { provider: "RAZORPAY", eventId } },
                data: { status: "PROCESSED", processedAt: new Date() }
            });
            return {
                success: true,
                message: "Webhook event acknowledged.",
                data: { eventId, ignored: true }
            };
        }

        if (SUCCESS_EVENTS.has(eventType)) {
            const paymentEntity = extractPaymentEntity(payload);
            const orderEntity = extractOrderEntity(payload);

            if (!paymentEntity?.id) {
                if (eventType === "payment.captured") {
                    throw new HttpError(400, "Missing captured payment.", "WEBHOOK_REFERENCE_MISSING");
                }
                await prisma.webhookEvent.update({
                    where: { provider_eventId: { provider: "RAZORPAY", eventId } },
                    data: { status: "PROCESSED", processedAt: new Date() }
                });

                return {
                    success: true,
                    message: "Webhook event acknowledged without a payment entity.",
                    data: { eventId, ignored: true }
                };
            }

            const result = await processSuccessEvent({
                eventId,
                eventType,
                payload,
                paymentEntity,
                orderEntity
            });

            return {
                success: true,
                message: result.duplicate
                    ? "Webhook event already finalized."
                    : "Payment finalized successfully.",
                data: result
            };
        }

        if (FAILURE_EVENTS.has(eventType)) {
            const result = await processFailureEvent({
                eventId,
                payload,
                paymentEntity: extractPaymentEntity(payload)
            });

            return {
                success: true,
                message: "Payment failure recorded.",
                data: result
            };
        }

        await prisma.webhookEvent.update({
            where: { provider_eventId: { provider: "RAZORPAY", eventId } },
            data: { status: "PROCESSED", processedAt: new Date() }
        });

        return {
            success: true,
            message: "Webhook event acknowledged.",
            data: { eventId, ignored: true }
        };
    } catch (error) {
        const paymentId = error?.paymentId || null;
        await markEventFailed(eventId, error instanceof HttpError ? error.message : "Webhook processing failed.", paymentId, null).catch(() => {});
        throw error;
    }
}
