import { paymentChanged } from "../services/automation.service.js";
import crypto from "node:crypto";
import QRCode from "qrcode";
import Razorpay from "razorpay";
import { prisma } from "../config/prisma.js";
import { HttpError } from "../utils/http-error.js";
import { decimalToPaise, formatInr, paiseToDecimalString } from "../utils/money.js";
import {
    PAYMENT_METHODS,
    PAYMENT_METHOD_VALUES,
    addDaysUtc,
    addMonthsUtc,
    buildUpiUri,
    getTodayIndiaUtcDate,
    isValidQrImageUrl,
    isValidTransactionReference,
    isValidUpiId,
    normalizeIdempotencyKey,
    normalizeTransactionReference,
    parseDateOnly,
    serializePayment
} from "../utils/payment.helpers.js";
import {
    finalizePaymentSuccess,
    finalizePaymentSuccessInTransaction,
    rejectPendingPayment
} from "./payment-finalization.service.js";
import { scheduleNotificationDispatch } from "./notification.service.js";
import {
    parseRazorpayAccountsConfig,
    validateRazorpayCredentialEntry
} from "./gateway-account.service.js";

const TERMINAL_PAYMENT_STATUSES = ["PAID", "FAILED", "REFUNDED", "CANCELLED"];
const MAX_PAYABLE_PAISE = 10_000_000_000;

function requireGymId(user) {
    if (!user?.gymId) {
        throw new HttpError(403, "Gym access is required.", "GYM_ACCESS_REQUIRED");
    }

    return user.gymId;
}

function assertPlainObject(body) {
    if (!body || typeof body !== "object" || Array.isArray(body)) {
        throw new HttpError(400, "A JSON object body is required.", "INVALID_BODY");
    }
}

function rejectUnknownFields(body, allowedFields) {
    const unknown = Object.keys(body).filter(key => !allowedFields.includes(key));

    if (unknown.length > 0) {
        throw new HttpError(
            400,
            `Unknown or unsupported fields: ${unknown.join(", ")}.`,
            "UNKNOWN_FIELDS",
            { unknownFields: unknown }
        );
    }
}

function normalizePaymentMethod(value) {
    if (typeof value !== "string") {
        return null;
    }

    const method = value.trim().toUpperCase();
    return PAYMENT_METHOD_VALUES.includes(method) ? method : null;
}

function getRazorpayCredentials(settings) {
    if (
        settings?.provider !== "RAZORPAY"
        || !settings.providerVerified
        || !settings.providerAccountId
        || !settings.providerCredentialRef
    ) {
        throw new HttpError(
            409,
            "Razorpay is not configured and verified for this gym.",
            "GATEWAY_NOT_CONFIGURED"
        );
    }

    const accounts = parseRazorpayAccountsConfig();
    const credential = validateRazorpayCredentialEntry(
        accounts[settings.providerCredentialRef]
    );

    if (credential.accountId !== settings.providerAccountId) {
        throw new HttpError(
            503,
            "Razorpay credentials do not match the gym's bound account.",
            "GATEWAY_ACCOUNT_MISMATCH"
        );
    }

    return {
        keyId: credential.keyId,
        keySecret: credential.keySecret,
        providerAccountId: credential.accountId
    };
}

function createRazorpayClient(credentials) {
    return new Razorpay({
        key_id: credentials.keyId,
        key_secret: credentials.keySecret
    });
}

async function getPaymentSettings(gymId) {
    const settings = await prisma.paymentSettings.findUnique({
        where: { gymId }
    });

    return settings ?? {
        gymId,
        businessName: null,
        upiId: null,
        qrImageUrl: null,
        provider: null,
        providerAccountId: null,
        providerCredentialRef: null,
        providerVerified: false,
        cashEnabled: true,
        upiEnabled: false,
        onlineEnabled: false
    };
}

export async function buildUpiDetails(payment, settings) {
    const configuredQrImageUrl = settings.qrImageUrl && isValidQrImageUrl(settings.qrImageUrl)
        ? settings.qrImageUrl
        : null;

    if (!settings.upiId || !isValidUpiId(settings.upiId)) {
        if (!configuredQrImageUrl) {
            throw new HttpError(
                409,
                "UPI is enabled but no valid UPI ID or QR image is configured for this gym.",
                "UPI_CONFIGURATION_REQUIRED"
            );
        }

        return {
            upiUri: null,
            qrImageDataUrl: null,
            configuredQrImageUrl,
            payeeUpiId: null,
            payeeName: settings.businessName || "Gym",
            amount: paiseToDecimalString(decimalToPaise(payment.amount)),
            currency: "INR",
            manualVerificationRequired: true
        };
    }

    const amountPaise = decimalToPaise(payment.amount);
    const upiUri = buildUpiUri({
        upiId: settings.upiId,
        businessName: settings.businessName,
        amountPaise,
        transactionReference: payment.id,
        note: `Membership payment ${payment.id.slice(0, 8)}`
    });
    const qrImageDataUrl = await QRCode.toDataURL(upiUri, {
        errorCorrectionLevel: "M",
        margin: 2,
        width: 320
    });

    return {
        upiUri,
        qrImageDataUrl,
        configuredQrImageUrl,
        payeeUpiId: settings.upiId,
        payeeName: settings.businessName || "Gym",
        amount: paiseToDecimalString(amountPaise),
        currency: "INR",
        manualVerificationRequired: true
    };
}

async function findIdempotentPayment(tx, gymId, idempotencyKey) {
    if (!idempotencyKey) {
        return null;
    }

    return tx.payment.findUnique({
        where: {
            gymId_idempotencyKey: {
                gymId,
                idempotencyKey
            }
        },
        include: {
            receipt: true,
            membership: {
                include: {
                    member: { select: { id: true, name: true, phone: true } },
                    plan: { select: { id: true, name: true, duration: true, price: true } }
                }
            }
        }
    });
}

async function attachPaymentIntentDetails(payment, settings) {
    if (payment.paymentMethod === PAYMENT_METHODS.UPI) {
        const upi = await buildUpiDetails(payment, settings);
        return serializePayment(payment, { upi });
    }

    if (payment.paymentMethod === PAYMENT_METHODS.RAZORPAY) {
        const credentials = getRazorpayCredentials(settings);

        return serializePayment(payment, {
            razorpay: {
                keyId: credentials.keyId,
                orderId: payment.providerOrderId,
                amount: decimalToPaise(payment.amount),
                currency: payment.currency || "INR",
                providerAccountId: payment.providerAccountId
            }
        });
    }

    return serializePayment(payment);
}

async function createRazorpayOrderForPayment(tx, payment, settings) {
    const credentials = getRazorpayCredentials(settings);
    const razorpay = createRazorpayClient(credentials);
    const amountPaise = decimalToPaise(payment.amount);
    const receipt = `pay_${payment.id.replace(/-/g, "").slice(0, 30)}`;

    let order;

    try {
        order = await razorpay.orders.create({
            amount: amountPaise,
            currency: payment.currency || "INR",
            receipt,
            notes: {
                gymId: payment.gymId,
                paymentId: payment.id,
                membershipId: payment.membershipId
            }
        });
    } catch (error) {
        throw new HttpError(
            502,
            "Razorpay order creation failed. Please retry safely with the same idempotency key.",
            "GATEWAY_ORDER_FAILED",
            { providerCode: error?.error?.code || error?.code || null }
        );
    }

    if (
        !order?.id
        || Number(order.amount) !== amountPaise
        || (order.currency && order.currency !== "INR")
    ) {
        throw new HttpError(
            502,
            "Razorpay returned an order that does not match the requested amount or currency.",
            "GATEWAY_ORDER_MISMATCH"
        );
    }

    return tx.payment.update({
        where: { id: payment.id },
        data: {
            provider: "RAZORPAY",
            providerAccountId: credentials.providerAccountId,
            providerOrderId: order.id,
            providerStatus: order.status || "created",
            providerMetadata: {
                orderId: order.id,
                amount: Number(order.amount),
                currency: order.currency || "INR",
                receipt
            }
        },
        include: {
            receipt: true,
            membership: {
                include: {
                    member: { select: { id: true, name: true, phone: true } },
                    plan: { select: { id: true, name: true, duration: true, price: true } }
                }
            }
        }
    });
}

export async function createMembershipPayment({ user, body, idempotencyHeader }) {
    const gymId = requireGymId(user);
    assertPlainObject(body);

    const allowedFields = [
        "memberId",
        "planId",
        "startDate",
        "paymentMethod",
        "idempotencyKey"
    ];
    rejectUnknownFields(body, allowedFields);

    const { memberId, planId, startDate, paymentMethod: rawPaymentMethod } = body;

    if (typeof memberId !== "string" || !memberId.trim()) {
        throw new HttpError(400, "memberId is required.", "INVALID_MEMBER_ID");
    }

    if (typeof planId !== "string" || !planId.trim()) {
        throw new HttpError(400, "planId is required.", "INVALID_PLAN_ID");
    }

    const paymentMethod = normalizePaymentMethod(rawPaymentMethod);

    if (!paymentMethod) {
        throw new HttpError(
            400,
            `paymentMethod must be one of: ${PAYMENT_METHOD_VALUES.join(", ")}.`,
            "INVALID_PAYMENT_METHOD"
        );
    }

    const requestedStart = startDate === undefined || startDate === null || startDate === ""
        ? null
        : parseDateOnly(startDate);

    if (startDate !== undefined && startDate !== null && startDate !== "" && !requestedStart) {
        throw new HttpError(
            400,
            "startDate must use YYYY-MM-DD format.",
            "INVALID_START_DATE"
        );
    }

    const headerKey = normalizeIdempotencyKey(idempotencyHeader);
    const bodyKey = normalizeIdempotencyKey(body.idempotencyKey);

    if (headerKey && bodyKey && headerKey !== bodyKey) {
        throw new HttpError(
            400,
            "Idempotency key in header and body must match.",
            "IDEMPOTENCY_KEY_MISMATCH"
        );
    }

    const idempotencyKey = headerKey || bodyKey || `pay:${crypto.randomUUID()}`;
    const settings = await getPaymentSettings(gymId);

    if (paymentMethod === PAYMENT_METHODS.CASH && !settings.cashEnabled) {
        throw new HttpError(409, "Cash payments are disabled for this gym.", "PAYMENT_METHOD_DISABLED");
    }

    if (paymentMethod === PAYMENT_METHODS.UPI && !settings.upiEnabled) {
        throw new HttpError(409, "UPI payments are disabled for this gym.", "PAYMENT_METHOD_DISABLED");
    }

    if (
        paymentMethod === PAYMENT_METHODS.UPI
        && (!settings.upiId || !isValidUpiId(settings.upiId))
        && (!settings.qrImageUrl || !isValidQrImageUrl(settings.qrImageUrl))
    ) {
        throw new HttpError(
            409,
            "UPI is enabled but no valid UPI ID or QR image is configured for this gym.",
            "UPI_CONFIGURATION_REQUIRED"
        );
    }

    if (paymentMethod === PAYMENT_METHODS.RAZORPAY) {
        if (!settings.onlineEnabled) {
            throw new HttpError(
                409,
                "Online payments are disabled for this gym.",
                "PAYMENT_METHOD_DISABLED"
            );
        }

        getRazorpayCredentials(settings);
    }

    let createdPaymentId = null;

    let result;

    try {
        result = await prisma.$transaction(async (tx) => {
        const existingIdempotent = await findIdempotentPayment(tx, gymId, idempotencyKey);

        if (existingIdempotent) {
            return {
                payment: existingIdempotent,
                created: false,
                idempotentReplay: true
            };
        }

        const member = await tx.member.findFirst({
            where: { id: memberId, gymId }
        });

        if (!member) {
            throw new HttpError(404, "Member not found in this gym.", "MEMBER_NOT_FOUND");
        }

        const plan = await tx.membershipPlan.findFirst({
            where: { id: planId, gymId }
        });

        if (!plan) {
            throw new HttpError(404, "Membership plan not found in this gym.", "PLAN_NOT_FOUND");
        }

        const planPricePaise = decimalToPaise(plan.price);

        if (planPricePaise <= 0 || planPricePaise > MAX_PAYABLE_PAISE) {
            throw new HttpError(
                400,
                "Membership plan price is outside the supported payment range.",
                "INVALID_AMOUNT"
            );
        }

        const activeMembership = await tx.membership.findFirst({
            where: {
                gymId,
                memberId: member.id,
                status: "ACTIVE",
                endDate: { gte: getTodayIndiaUtcDate() }
            },
            orderBy: { endDate: "desc" }
        });

        if (
            activeMembership
            && requestedStart
            && requestedStart <= activeMembership.endDate
        ) {
            throw new HttpError(
                409,
                "The requested membership start date overlaps an active membership.",
                "ACTIVE_MEMBERSHIP_EXISTS"
            );
        }

        const duplicatePayment = await tx.payment.findFirst({
            where: {
                gymId,
                status: "PENDING",
                paymentMethod,
                membership: {
                    is: {
                        memberId: member.id,
                        gymId
                    }
                }
            }
        });

        if (duplicatePayment) {
            throw new HttpError(
                409,
                "An active pending payment already exists for this member and payment method.",
                "DUPLICATE_PENDING_PAYMENT"
            );
        }

        const today = getTodayIndiaUtcDate();
        const membershipStart = requestedStart || (
            activeMembership
                ? addDaysUtc(activeMembership.endDate, 1)
                : today
        );

        const membership = await tx.membership.create({
            data: {
                gymId,
                memberId: member.id,
                planId: plan.id,
                startDate: membershipStart,
                endDate: addMonthsUtc(membershipStart, plan.duration),
                status: "PENDING"
            }
        });

        const payment = await tx.payment.create({
            data: {
                gymId,
                membershipId: membership.id,
                amount: plan.price,
                currency: "INR",
                status: "PENDING",
                paymentMethod,
                idempotencyKey,
                createdBy: user.userId,
                provider: paymentMethod === PAYMENT_METHODS.RAZORPAY ? "RAZORPAY" : null,
                providerAccountId: paymentMethod === PAYMENT_METHODS.RAZORPAY
                    ? settings.providerAccountId
                    : null
            },
            include: {
                receipt: true,
                membership: {
                    include: {
                        member: { select: { id: true, name: true, phone: true } },
                        plan: { select: { id: true, name: true, duration: true, price: true } }
                    }
                }
            }
        });

        await paymentChanged(tx, payment.id);
        createdPaymentId = payment.id;

        return {
            payment,
            created: true,
            idempotentReplay: false
        };
        }, {
            isolationLevel: "Serializable"
        });
    } catch (error) {
        if (error?.code === "P2002" && idempotencyKey) {
            const existing = await findIdempotentPayment(prisma, gymId, idempotencyKey);

            if (existing) {
                result = {
                    payment: existing,
                    created: false,
                    idempotentReplay: true
                };
            } else {
                throw error;
            }
        } else {
            throw error;
        }
    }

    let payment = result.payment;
    if (result.idempotentReplay && (payment.membership.memberId !== memberId
        || payment.membership.planId !== planId || payment.paymentMethod !== paymentMethod
        || (requestedStart && +payment.membership.startDate !== +requestedStart))) {
        throw new HttpError(409, "Idempotency key already used for another request.", "IDEMPOTENCY_CONFLICT");
    }

    if (
        payment.paymentMethod === PAYMENT_METHODS.RAZORPAY
        && payment.status === "PENDING"
        && !payment.providerOrderId
    ) {
        try {
            payment = await prisma.$transaction(async tx => {
                await tx.$queryRaw`SELECT "id" FROM "Payment" WHERE "id" = ${payment.id} AND "gymId" = ${gymId} FOR UPDATE`;
                const current = await findIdempotentPayment(tx, gymId, idempotencyKey);
                if (current.providerOrderId || current.status !== "PENDING") return current;
                return createRazorpayOrderForPayment(tx, current, settings);
            }, { timeout: 20_000 });
        } catch (error) {
            await prisma.paymentAudit.create({
                data: {
                    gymId,
                    paymentId: payment.id,
                    action: "GATEWAY_ORDER_FAILED",
                    actorId: user.userId,
                    details: {
                        code: error.code || "GATEWAY_ORDER_FAILED"
                    }
                }
            });

            throw error;
        }
    }

    return {
        payment: await attachPaymentIntentDetails(payment, settings),
        created: result.created && createdPaymentId === payment.id,
        idempotentReplay: result.idempotentReplay
    };
}

export async function listPayments({ user, query }) {
    const gymId = requireGymId(user);
    const page = Math.max(1, Number.parseInt(query.page || "1", 10) || 1);
    const requestedLimit = Number.parseInt(query.limit || "20", 10) || 20;
    const limit = Math.min(100, Math.max(1, requestedLimit));
    const status = typeof query.status === "string" && query.status.trim()
        ? query.status.trim().toUpperCase()
        : null;
    const method = typeof query.paymentMethod === "string" && query.paymentMethod.trim()
        ? normalizePaymentMethod(query.paymentMethod)
        : null;

    const where = { gymId };

    if (status) {
        if (!["PENDING", "PAID", "FAILED", "REFUNDED", "CANCELLED"].includes(status)) {
            throw new HttpError(400, "Invalid payment status filter.", "INVALID_STATUS");
        }
        where.status = status;
    }

    if (query.paymentMethod !== undefined && query.paymentMethod !== "") {
        if (!method) {
            throw new HttpError(400, "Invalid payment method filter.", "INVALID_PAYMENT_METHOD");
        }
        where.paymentMethod = method;
    }

    const [payments, total] = await Promise.all([
        prisma.payment.findMany({
            where,
            include: {
                receipt: true,
                membership: {
                    include: {
                        member: { select: { id: true, name: true, phone: true } },
                        plan: { select: { id: true, name: true, duration: true } }
                    }
                }
            },
            orderBy: { createdAt: "desc" },
            skip: (page - 1) * limit,
            take: limit
        }),
        prisma.payment.count({ where })
    ]);

    return {
        data: payments.map(payment => serializePayment(payment)),
        pagination: {
            page,
            limit,
            total,
            totalPages: Math.ceil(total / limit)
        }
    };
}

export async function getPaymentById({ user, paymentId }) {
    const gymId = requireGymId(user);
    const payment = await prisma.payment.findFirst({
        where: { id: paymentId, gymId },
        include: {
            receipt: true,
            membership: {
                include: {
                    member: { select: { id: true, name: true, phone: true } },
                    plan: { select: { id: true, name: true, duration: true, price: true } }
                }
            },
            audits: {
                orderBy: { createdAt: "desc" },
                take: 20
            },
            notificationEvents: {
                select: {
                    id: true,
                    channel: true,
                    template: true,
                    status: true,
                    attempts: true,
                    maxAttempts: true,
                    lastAttemptAt: true,
                    sentAt: true,
                    lastError: true
                }
            }
        }
    });

    if (!payment) {
        throw new HttpError(404, "Payment not found.", "PAYMENT_NOT_FOUND");
    }

    if (payment.status === "PENDING") {
        const settings = await getPaymentSettings(gymId);

        if (payment.paymentMethod === PAYMENT_METHODS.UPI && settings.upiEnabled) {
            return serializePayment(payment, { upi: await buildUpiDetails(payment, settings) });
        }

        if (payment.paymentMethod === PAYMENT_METHODS.RAZORPAY && settings.onlineEnabled) {
            return serializePayment(payment, {
                razorpay: {
                    keyId: getRazorpayCredentials(settings).keyId,
                    orderId: payment.providerOrderId,
                    amount: decimalToPaise(payment.amount),
                    currency: payment.currency || "INR",
                    providerAccountId: payment.providerAccountId
                }
            });
        }
    }

    return serializePayment(payment);
}

export async function getMemberPaymentHistory({ user, memberId }) {
    const gymId = requireGymId(user);
    const member = await prisma.member.findFirst({
        where: { id: memberId, gymId },
        select: { id: true, name: true, phone: true }
    });

    if (!member) {
        throw new HttpError(404, "Member not found in this gym.", "MEMBER_NOT_FOUND");
    }

    const payments = await prisma.payment.findMany({
        where: {
            gymId,
            membership: {
                is: {
                    memberId: member.id,
                    gymId
                }
            }
        },
        include: {
            receipt: true,
            membership: {
                include: {
                    plan: { select: { id: true, name: true, duration: true } }
                }
            }
        },
        orderBy: { createdAt: "desc" }
    });

    return {
        member,
        payments: payments.map(payment => serializePayment(payment))
    };
}

export async function cancelPayment({ user, paymentId, body }) {
    const gymId = requireGymId(user);
    assertPlainObject(body);
    rejectUnknownFields(body, []);

    return prisma.$transaction(async (tx) => {
        await tx.$queryRaw`
            SELECT "id"
            FROM "Payment"
            WHERE "id" = ${paymentId}
              AND "gymId" = ${gymId}
            FOR UPDATE
        `;

        const payment = await tx.payment.findFirst({
            where: { id: paymentId, gymId },
            include: { membership: true }
        });

        if (!payment) {
            throw new HttpError(404, "Payment not found.", "PAYMENT_NOT_FOUND");
        }

        if (payment.status !== "PENDING") {
            throw new HttpError(
                409,
                "Only pending payments can be cancelled.",
                "PAYMENT_NOT_CANCELLABLE"
            );
        }

        const updated = await tx.payment.updateMany({
            where: {
                id: payment.id,
                gymId,
                status: "PENDING"
            },
            data: {
                status: "CANCELLED",
                cancelledAt: new Date(),
                cancelledBy: user.userId
            }
        });

        if (updated.count !== 1) {
            throw new HttpError(
                409,
                "Payment was modified by another request. Please retry.",
                "PAYMENT_STATE_CONFLICT"
            );
        }

        if (payment.membership.status === "PENDING") {
            await tx.membership.update({
                where: { id: payment.membership.id },
                data: { status: "CANCELLED" }
            });
        }

        await paymentChanged(tx, payment.id);
        await tx.paymentAudit.create({
            data: {
                gymId,
                paymentId: payment.id,
                action: "PAYMENT_CANCELLED",
                actorId: user.userId
            }
        });

        const cancelled = await tx.payment.findUnique({
            where: { id: payment.id },
            include: {
                receipt: true,
                membership: {
                    include: {
                        member: { select: { id: true, name: true, phone: true } },
                        plan: { select: { id: true, name: true } }
                    }
                }
            }
        });

        return serializePayment(cancelled);
    }, {
        isolationLevel: "Serializable"
    });
}

export async function verifyPayment({ user, paymentId, body }) {
    const gymId = requireGymId(user);
    assertPlainObject(body);
    rejectUnknownFields(body, ["transactionReference", "method"]);

    const normalizedReference = normalizeTransactionReference(body.transactionReference);

    if (!isValidTransactionReference(normalizedReference)) {
        throw new HttpError(
            400,
            "A valid payment reference/UTR (8-40 alphanumeric characters) is required.",
            "INVALID_TRANSACTION_REFERENCE"
        );
    }

    const method = typeof body.method === "string"
        ? body.method.trim().toUpperCase()
        : "MANUAL_VERIFICATION";

    if (!["MANUAL_VERIFICATION", "CASH", "UPI"].includes(method)) {
        throw new HttpError(400, "Invalid verification method.", "INVALID_VERIFICATION_METHOD");
    }

    const existingPayment = await prisma.payment.findFirst({
        where: { id: paymentId, gymId },
        select: { paymentMethod: true, status: true }
    });

    if (!existingPayment) {
        throw new HttpError(404, "Payment not found.", "PAYMENT_NOT_FOUND");
    }

    if (existingPayment.paymentMethod === PAYMENT_METHODS.RAZORPAY) {
        throw new HttpError(
            409,
            "Razorpay payments must be finalized by a verified Razorpay webhook.",
            "WEBHOOK_VERIFICATION_REQUIRED"
        );
    }

    if (
        method !== "MANUAL_VERIFICATION"
        && method !== existingPayment.paymentMethod
    ) {
        throw new HttpError(
            400,
            "Verification method must match the payment method.",
            "VERIFICATION_METHOD_MISMATCH"
        );
    }

    const verificationMethod = method === "MANUAL_VERIFICATION"
        ? "MANUAL_VERIFICATION"
        : `MANUAL_${method}`;

    const result = await finalizePaymentSuccessInTransaction({
        gymId,
        paymentId,
        transactionReference: normalizedReference,
        verificationMethod,
        verifiedBy: user.userId,
        auditActorId: user.userId
    });

    if (result.alreadyProcessed) {
        throw new HttpError(
            409,
            "This payment has already been verified.",
            "PAYMENT_ALREADY_VERIFIED"
        );
    }

    scheduleNotificationDispatch(result.notificationEvent?.id);

    return {
        payment: serializePayment(result.payment),
        membership: result.membership,
        receipt: result.receipt,
        alreadyProcessed: false
    };
}

export async function rejectPayment({ user, paymentId, body }) {
    const gymId = requireGymId(user);
    assertPlainObject(body);
    rejectUnknownFields(body, ["reason"]);

    if (typeof body.reason !== "string" || body.reason.trim().length < 3 || body.reason.trim().length > 500) {
        throw new HttpError(
            400,
            "A rejection reason between 3 and 500 characters is required.",
            "INVALID_REJECTION_REASON"
        );
    }

    const payment = await prisma.$transaction(
        tx => rejectPendingPayment(tx, {
            gymId,
            paymentId,
            rejectedBy: user.userId,
            reason: body.reason.trim()
        }),
        { isolationLevel: "Serializable" }
    );

    return serializePayment(payment);
}

export async function getPaymentGatewayConfiguration(gymId) {
    return getPaymentSettings(gymId);
}

export async function finalizeRazorpayPayment(params) {
    return finalizePaymentSuccessInTransaction(params);
}

export async function markPaymentFailed({ gymId, paymentId, reason }) {
    return prisma.$transaction(async (tx) => {
        await tx.$queryRaw`
            SELECT "id"
            FROM "Payment"
            WHERE "id" = ${paymentId}
              AND "gymId" = ${gymId}
            FOR UPDATE
        `;

        const payment = await tx.payment.findFirst({
            where: { id: paymentId, gymId },
            include: { membership: true }
        });

        if (!payment) {
            throw new HttpError(404, "Payment not found.", "PAYMENT_NOT_FOUND");
        }

        if (payment.status === "PAID" || payment.status === "REFUNDED") {
            return payment;
        }

        if (payment.status === "FAILED" || payment.status === "CANCELLED") {
            return payment;
        }

        await tx.payment.update({
            where: { id: payment.id },
            data: {
                status: "FAILED",
                failureReason: String(reason || "Provider reported payment failure.").slice(0, 500)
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
                gymId,
                paymentId: payment.id,
                action: "PROVIDER_PAYMENT_FAILED",
                details: { reason: String(reason || "").slice(0, 500) }
            }
        });

        return tx.payment.findUnique({ where: { id: payment.id } });
    });
}

export { getRazorpayCredentials };
