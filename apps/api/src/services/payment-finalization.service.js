import { paymentChanged } from "../services/automation.service.js";
import { prisma } from "../config/prisma.js";
import { HttpError } from "../utils/http-error.js";
import { decimalToPaise } from "../utils/money.js";
import {
    addDaysUtc,
    addMonthsUtc,
    buildReceiptNumber,
    getTodayIndiaUtcDate
} from "../utils/payment.helpers.js";
import { createNotificationEvent } from "./notification.service.js";

async function lockPayment(tx, gymId, paymentId) {
    await tx.$queryRaw`
        SELECT "id"
        FROM "Payment"
        WHERE "id" = ${paymentId}
          AND "gymId" = ${gymId}
        FOR UPDATE
    `;

    return tx.payment.findFirst({
        where: { id: paymentId, gymId },
        include: {
            gym: true,
            receipt: true,
            membership: {
                include: {
                    member: true,
                    plan: true
                }
            }
        }
    });
}

function calculateActivatedMembership(membership, today) {
    const planDuration = membership.plan.duration;

    if (membership.status === "CANCELLED") {
        throw new HttpError(
            409,
            "A cancelled membership cannot be activated by this payment.",
            "MEMBERSHIP_CANCELLED"
        );
    }

    if (membership.status === "FROZEN") {
        throw new HttpError(
            409,
            "A frozen membership must be unfrozen before payment verification.",
            "MEMBERSHIP_FROZEN"
        );
    }

    if (membership.status === "ACTIVE" && membership.endDate >= today) {
        return {
            startDate: membership.startDate,
            endDate: membership.endDate,
            status: "ACTIVE"
        };
    }

    if (membership.status === "ACTIVE" && membership.endDate < today) {
        return {
            startDate: today,
            endDate: addMonthsUtc(today, planDuration),
            status: "ACTIVE"
        };
    }

    if (membership.status === "PENDING") {
        const effectiveStart = membership.startDate >= today
            ? membership.startDate
            : today;

        return {
            startDate: effectiveStart,
            endDate: addMonthsUtc(effectiveStart, planDuration),
            status: "ACTIVE"
        };
    }

    if (membership.status === "EXPIRED") {
        return {
            startDate: today,
            endDate: addMonthsUtc(today, planDuration),
            status: "ACTIVE"
        };
    }

    throw new HttpError(
        409,
        "Membership is not in a state that can be activated.",
        "INVALID_MEMBERSHIP_STATE"
    );
}

export async function finalizePaymentSuccess(tx, {
    gymId,
    paymentId,
    transactionReference,
    verificationMethod,
    verifiedBy = null,
    providerPaymentId = null,
    providerStatus = null,
    providerMetadata = undefined,
    paidAt = new Date(),
    auditActorId = verifiedBy
}) {
    const payment = await lockPayment(tx, gymId, paymentId);

    if (!payment) {
        throw new HttpError(404, "Payment not found.", "PAYMENT_NOT_FOUND");
    }

    if (payment.status === "PAID") {
        let receipt = payment.receipt;

        if (!receipt) {
            receipt = await tx.receipt.upsert({
                where: { paymentId: payment.id },
                create: {
                    gymId,
                    paymentId: payment.id,
                    receiptNumber: buildReceiptNumber(gymId, payment.id),
                    issuedAt: payment.paidAt || payment.createdAt
                },
                update: {}
            });
        }

        return {
            payment,
            membership: payment.membership,
            receipt,
            notificationEvent: await tx.notificationEvent.findUnique({
                where: {
                    paymentId_channel_template: {
                        paymentId: payment.id,
                        channel: "WHATSAPP",
                        template: "PAYMENT_RECEIPT"
                    }
                }
            }),
            alreadyProcessed: true
        };
    }

    if (payment.status !== "PENDING") {
        throw new HttpError(
            409,
            `Payment in ${payment.status} state cannot be marked successful.`,
            "INVALID_PAYMENT_STATE"
        );
    }

    const membership = payment.membership;

    if (
        !membership
        || membership.gymId !== gymId
        || membership.member.gymId !== gymId
        || membership.plan.gymId !== gymId
    ) {
        throw new HttpError(
            409,
            "Payment membership, member, and plan must belong to the same gym.",
            "TENANT_MISMATCH"
        );
    }

    const today = getTodayIndiaUtcDate();
    const nextMembership = calculateActivatedMembership(membership, today);

    if (
        membership.status === "PENDING"
        || membership.status === "EXPIRED"
        || (membership.status === "ACTIVE" && membership.endDate < today)
    ) {
        await tx.membership.update({
            where: { id: membership.id },
            data: nextMembership
        });
    }

    const normalizedReference = transactionReference || payment.transactionId || null;
    const paymentUpdate = await tx.payment.updateMany({
        where: {
            id: payment.id,
            gymId,
            status: "PENDING"
        },
        data: {
            status: "PAID",
            transactionId: normalizedReference,
            paidAt,
            verifiedAt: paidAt,
            verifiedBy,
            verificationMethod,
            providerPaymentId: providerPaymentId || payment.providerPaymentId,
            providerStatus: providerStatus || payment.providerStatus,
            providerMetadata: providerMetadata === undefined
                ? payment.providerMetadata
                : providerMetadata,
            failureReason: null,
            rejectionReason: null
        }
    });

    if (paymentUpdate.count !== 1) {
        throw new HttpError(
            409,
            "Payment was modified by another request. Please retry.",
            "PAYMENT_STATE_CONFLICT"
        );
    }

    let receipt = await tx.receipt.findUnique({
        where: { paymentId: payment.id }
    });

    if (!receipt) {
        receipt = await tx.receipt.create({
            data: {
                gymId,
                paymentId: payment.id,
                receiptNumber: buildReceiptNumber(gymId, payment.id),
                issuedAt: paidAt
            }
        });
    }

    const notificationEvent = await createNotificationEvent(tx, {
        gymId,
        paymentId: payment.id,
        member: membership.member,
        gym: payment.gym,
        plan: membership.plan,
        receipt,
        paymentMethod: payment.paymentMethod,
        transactionReference: normalizedReference
    });

    await paymentChanged(tx, payment.id);
    await tx.paymentAudit.create({
        data: {
            gymId,
            paymentId: payment.id,
            action: "PAYMENT_SUCCESS",
            actorId: auditActorId,
            details: {
                verificationMethod,
                transactionReference: normalizedReference,
                providerPaymentId,
                amountPaise: decimalToPaise(payment.amount),
                receiptNumber: receipt.receiptNumber
            }
        }
    });

    const updatedPayment = await tx.payment.findUnique({
        where: { id: payment.id },
        include: {
            gym: true,
            receipt: true,
            membership: {
                include: {
                    member: true,
                    plan: true
                }
            }
        }
    });

    const updatedMembership = await tx.membership.findUnique({
        where: { id: membership.id },
        include: {
            member: true,
            plan: true
        }
    });

    return {
        payment: updatedPayment,
        membership: updatedMembership,
        receipt,
        notificationEvent,
        alreadyProcessed: false
    };
}

export async function finalizePaymentSuccessInTransaction(params) {
    return prisma.$transaction(
        tx => finalizePaymentSuccess(tx, params),
        { isolationLevel: "Serializable" }
    );
}

export async function rejectPendingPayment(tx, {
    gymId,
    paymentId,
    rejectedBy,
    reason
}) {
    const payment = await lockPayment(tx, gymId, paymentId);

    if (!payment) {
        throw new HttpError(404, "Payment not found.", "PAYMENT_NOT_FOUND");
    }

    if (payment.status !== "PENDING") {
        throw new HttpError(
            409,
            `Payment in ${payment.status} state cannot be rejected.`,
            "INVALID_PAYMENT_STATE"
        );
    }

    const updateResult = await tx.payment.updateMany({
        where: {
            id: payment.id,
            gymId,
            status: "PENDING"
        },
        data: {
            status: "FAILED",
            rejectedAt: new Date(),
            rejectedBy,
            rejectionReason: reason,
            failureReason: reason,
            verifiedBy: null,
            verifiedAt: null
        }
    });

    if (updateResult.count !== 1) {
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
            action: "PAYMENT_REJECTED",
            actorId: rejectedBy,
            details: {
                reason,
                amountPaise: decimalToPaise(payment.amount)
            }
        }
    });

    return tx.payment.findUnique({
        where: { id: payment.id },
        include: {
            receipt: true,
            membership: {
                include: {
                    member: true,
                    plan: true
                }
            }
        }
    });
}
