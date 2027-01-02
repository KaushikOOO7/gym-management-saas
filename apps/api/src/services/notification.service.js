import { prisma } from "../config/prisma.js";
import { HttpError } from "../utils/http-error.js";
import { formatInr, decimalToPaise } from "../utils/money.js";
import { isSafeHttpsUrl } from "../utils/payment.helpers.js";

const CHANNEL = "WHATSAPP";
const TEMPLATE = "PAYMENT_RECEIPT";
const MAX_ERROR_LENGTH = 500;

function sanitizeError(error) {
    const message = error?.message || "Notification delivery failed.";
    return String(message).slice(0, MAX_ERROR_LENGTH);
}

function normalizePhone(phone) {
    if (typeof phone !== "string") {
        return null;
    }

    const digits = phone.replace(/[^0-9]/g, "");
    return digits.length >= 10 && digits.length <= 15 ? digits : null;
}

export async function createNotificationEvent(tx, {
    gymId,
    paymentId,
    member,
    gym,
    plan,
    receipt,
    paymentMethod,
    transactionReference
}) {
    const config = await tx.automationConfig.findUnique({
        where: { gymId_workflowKey: { gymId, workflowKey: "PAYMENT_CONFIRMATION" } }
    });
    if (config?.enabled === false) return null;
    const payment = await tx.payment.findUnique({
        where: { id: paymentId },
        select: { amount: true, currency: true }
    });

    if (!payment) {
        throw new HttpError(404, "Payment not found for notification.", "PAYMENT_NOT_FOUND");
    }

    const amountPaise = decimalToPaise(payment.amount);
    const payload = {
        memberName: member.name,
        gymName: gym.name,
        amount: formatInr(amountPaise),
        amountPaise,
        currency: payment.currency || "INR",
        planName: plan.name,
        receiptNumber: receipt.receiptNumber,
        paymentId,
        paymentMethod,
        transactionReference
    };

    const existing = await tx.notificationEvent.findUnique({
        where: {
            paymentId_channel_template: {
                paymentId,
                channel: CHANNEL,
                template: TEMPLATE
            }
        }
    });

    if (existing) {
        return existing;
    }

    await tx.automationExecution.create({
        data: { gymId, workflowKey: "PAYMENT_CONFIRMATION", status: "QUEUED", summary: { paymentId } }
    });
    return tx.notificationEvent.create({
        data: {
            gymId,
            paymentId,
            channel: CHANNEL,
            template: TEMPLATE,
            recipient: normalizePhone(member.phone),
            payload,
            status: "PENDING"
        }
    });
}

function getProviderConfig(channel) {
    const sheets = channel === "GOOGLE_SHEETS";
    const provider = sheets ? "N8N" : (process.env.WHATSAPP_PROVIDER || "").trim().toUpperCase();

    const isPrivateOrLocalHost = (hostname) => {
        const h = hostname.toLowerCase().replace(/^\[|\]$/g, "");
        if (h === "localhost" || h.endsWith(".localhost") || h === "::1" || h === "0.0.0.0") return true;
        if (/^127\./.test(h) || /^10\./.test(h) || /^169\.254\./.test(h) || /^192\.168\./.test(h)) return true;
        const match172 = /^172\.(\d{1,3})\./.exec(h);
        if (match172 && Number(match172[1]) >= 16 && Number(match172[1]) <= 31) return true;
        if (h.startsWith("fc") || h.startsWith("fd") || h.startsWith("fe80:")) return true;
        return false;
    };

    const isSafeWebhookUrl = (value) => {
        if (isSafeHttpsUrl(value)) {
            if (process.env.NODE_ENV === "production") {
                try {
                    const parsed = new URL(value.trim());
                    if (isPrivateOrLocalHost(parsed.hostname)) return false;
                } catch {
                    return false;
                }
            }
            return true;
        }

        if (process.env.NODE_ENV === "production" || typeof value !== "string") {
            return false;
        }

        try {
            const parsed = new URL(value.trim());
            return parsed.protocol === "http:"
                && ["localhost", "127.0.0.1"].includes(parsed.hostname)
                && !parsed.username
                && !parsed.password;
        } catch {
            return false;
        }
    };

    if (provider === "N8N") {
        const webhookUrl = sheets ? process.env.SHEETS_WEBHOOK_URL : process.env.WHATSAPP_WEBHOOK_URL;
        const webhookSecret = sheets ? process.env.SHEETS_WEBHOOK_SECRET : process.env.WHATSAPP_WEBHOOK_SECRET;

        if (!webhookUrl || !isSafeWebhookUrl(webhookUrl)) {
            return {
                configured: false,
                reason: (sheets ? "SHEETS" : "WHATSAPP") + "_WEBHOOK_URL must be a valid HTTPS URL."
            };
        }

        if (!webhookSecret || webhookSecret.length < 16) {
            return {
                configured: false,
                reason: (sheets ? "SHEETS" : "WHATSAPP") + "_WEBHOOK_SECRET must be configured for authenticated webhook delivery."
            };
        }

        return {
            configured: true,
            provider,
            webhookUrl,
            webhookSecret
        };
    }

    if (provider === "META_CLOUD_API") {
        const accessToken = process.env.WHATSAPP_ACCESS_TOKEN;
        const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
        const apiVersion = process.env.WHATSAPP_API_VERSION || "v20.0";

        if (!accessToken || !phoneNumberId || !/^v\d+\.\d+$/.test(apiVersion)) {
            return {
                configured: false,
                reason: "Meta WhatsApp Cloud API credentials are not configured."
            };
        }

        return {
            configured: true,
            provider,
            accessToken,
            phoneNumberId,
            apiVersion
        };
    }

    return {
        configured: false,
        reason: "WHATSAPP_PROVIDER is not configured."
    };
}

async function sendToN8n(config, event) {
    const response = await fetch(config.webhookUrl, {
        method: "POST",
        redirect: "error",
        headers: {
            "Content-Type": "application/json",
            "X-Webhook-Secret": config.webhookSecret,
            "Idempotency-Key": event.id
        },
        body: JSON.stringify({
            event: event.template,
            gymId: event.gymId,
            notificationId: event.id,
            recipient: event.recipient,
            payload: event.payload
        }),
        signal: AbortSignal.timeout(10000)
    });

    if (!response.ok) {
        throw new Error(`n8n webhook returned HTTP ${response.status}.`);
    }
}

async function sendToMeta(config, event) {
    if (!normalizePhone(event.recipient)) {
        throw new Error("Member phone number is not valid for WhatsApp delivery.");
    }

    const url = `https://graph.facebook.com/${config.apiVersion}/${config.phoneNumberId}/messages`;
    const text = event.payload.text || [
        `${event.payload.memberName}, your payment at ${event.payload.gymName} was successful.`,
        `Amount: ${event.payload.amount}`,
        `Plan: ${event.payload.planName}`,
        `Receipt: ${event.payload.receiptNumber}`
    ].join("\n");

    const response = await fetch(url, {
        method: "POST",
        redirect: "error",
        headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${config.accessToken}`
        },
        body: JSON.stringify({
            messaging_product: "whatsapp",
            to: normalizePhone(event.recipient),
            type: "text",
            text: { body: text }
        }),
        signal: AbortSignal.timeout(10000)
    });

    if (!response.ok) {
        throw new Error(`Meta WhatsApp API returned HTTP ${response.status}.`);
    }
}

export async function dispatchNotificationEvent(eventId, gymId = null) {
    const event = await prisma.notificationEvent.findFirst({
        where: {
            id: eventId,
            ...(gymId ? { gymId } : {})
        }
    });

    if (!event) {
        throw new HttpError(404, "Notification event not found.", "NOTIFICATION_NOT_FOUND");
    }

    if (event.status === "SENT") {
        return { status: "SENT", configured: true, alreadySent: true };
    }

    if (event.attempts >= event.maxAttempts) {
        return { status: "FAILED", configured: true, reason: "Maximum delivery attempts reached." };
    }

    const workflowKey = event.template === "PAYMENT_RECEIPT" ? "PAYMENT_CONFIRMATION" : event.template;
    const workflow = await prisma.automationConfig.findUnique({
        where: { gymId_workflowKey: { gymId: event.gymId, workflowKey } }
    });
    if (workflow?.enabled === false || (event.template === "PAYMENT_PENDING_REMINDER"
        && !await prisma.payment.findFirst({ where: { id: event.payload.paymentId, gymId: event.gymId, status: "PENDING" } }))) {
        await prisma.notificationEvent.updateMany({
            where: { id: event.id, status: "PENDING", leaseUntil: null },
            data: { status: "FAILED", lastError: "Workflow paused or payment no longer pending." }
        });
        return { status: "FAILED", configured: true };
    }
    const config = getProviderConfig(event.channel);

    if (!config.configured) {
        await prisma.notificationEvent.update({
            where: { id: event.id },
            data: {
                lastError: config.reason.slice(0, MAX_ERROR_LENGTH),
                nextAttemptAt: new Date(Date.now() + 60_000)
            }
        });

        return {
            status: event.status,
            configured: false,
            reason: config.reason
        };
    }

    // Claim before doing network I/O. A worker crash releases the lease after one minute.
    const now = new Date();
    const leaseUntil = new Date(+now + 60_000);
    const claim = await prisma.notificationEvent.updateMany({
        where: { id: event.id, status: "PENDING", attempts: event.attempts,
            OR: [{ leaseUntil: null }, { leaseUntil: { lte: now } }] },
        data: { leaseUntil }
    });
    if (!claim.count) return { status: "PENDING", configured: true, claimed: false };

    try {
        if (config.provider === "N8N") {
            await sendToN8n(config, event);
        } else {
            await sendToMeta(config, event);
        }

        await prisma.notificationEvent.update({
            where: { id: event.id, leaseUntil },
            data: {
                leaseUntil: null,
                status: "SENT",
                attempts: event.attempts + 1,
                lastAttemptAt: new Date(),
                sentAt: new Date(),
                lastError: null
            }
        });

        return { status: "SENT", configured: true };
    } catch (error) {
        const attempts = event.attempts + 1;
        const terminal = attempts >= event.maxAttempts;
        const backoffMinutes = Math.min(60, 2 ** attempts);

        await prisma.notificationEvent.update({
            where: { id: event.id, leaseUntil },
            data: {
                leaseUntil: null,
                status: terminal ? "FAILED" : "PENDING",
                attempts,
                lastAttemptAt: new Date(),
                nextAttemptAt: new Date(Date.now() + backoffMinutes * 60 * 1000),
                lastError: sanitizeError(error)
            }
        });

        return {
            status: terminal ? "FAILED" : "PENDING",
            configured: true,
            reason: sanitizeError(error)
        };
    }
}

export async function dispatchPendingNotifications(limit = 20, gymId = null) {
    const events = await prisma.notificationEvent.findMany({
        where: {
            status: "PENDING",
            nextAttemptAt: { lte: new Date() },
            OR: [{ leaseUntil: null }, { leaseUntil: { lte: new Date() } }],
            ...(gymId ? { gymId } : {})
        },
        orderBy: { createdAt: "asc" },
        take: limit,
        select: { id: true, attempts: true, maxAttempts: true }
    });

    const results = [];

    for (const event of events) {
        if (event.attempts >= event.maxAttempts) {
            continue;
        }

        results.push({
            id: event.id,
            ...(await dispatchNotificationEvent(event.id, gymId))
        });
    }

    return results;
}

export function scheduleNotificationDispatch(eventId) {
    if (!eventId || process.env.NODE_ENV === "test") {
        return;
    }

    setImmediate(() => {
        dispatchNotificationEvent(eventId).catch(error => {
            console.error("Notification dispatch error:", sanitizeError(error));
        });
    });
}
