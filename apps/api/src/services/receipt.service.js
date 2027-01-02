import PDFDocument from "pdfkit";
import { prisma } from "../config/prisma.js";
import { HttpError } from "../utils/http-error.js";
import { decimalToPaise, formatInr } from "../utils/money.js";
import { serializePayment } from "../utils/payment.helpers.js";

function formatDate(date) {
    if (!date) {
        return "-";
    }

    return new Intl.DateTimeFormat("en-IN", {
        timeZone: "Asia/Kolkata",
        year: "numeric",
        month: "short",
        day: "2-digit"
    }).format(new Date(date));
}

function serializeReceipt(receipt) {
    const payment = receipt.payment;
    const membership = payment?.membership;

    return {
        id: receipt.id,
        gymId: receipt.gymId,
        paymentId: receipt.paymentId,
        receiptNumber: receipt.receiptNumber,
        issuedAt: receipt.issuedAt,
        amount: payment?.amount?.toFixed ? payment.amount.toFixed(2) : String(payment?.amount ?? "0.00"),
        currency: payment?.currency || "INR",
        paymentMethod: payment?.paymentMethod || null,
        transactionReference: payment?.transactionId || payment?.providerPaymentId || null,
        paidAt: payment?.paidAt || receipt.issuedAt,
        member: membership?.member
            ? {
                id: membership.member.id,
                name: membership.member.name,
                phone: membership.member.phone
            }
            : null,
        membership: membership
            ? {
                id: membership.id,
                startDate: membership.startDate,
                endDate: membership.endDate,
                status: membership.status
            }
            : null,
        plan: membership?.plan
            ? {
                id: membership.plan.id,
                name: membership.plan.name,
                duration: membership.plan.duration
            }
            : null,
        gym: receipt.gym
            ? {
                id: receipt.gym.id,
                name: receipt.gym.name,
                email: receipt.gym.email,
                phone: receipt.gym.phone,
                address: receipt.gym.address
            }
            : null
    };
}

const receiptInclude = {
    gym: true,
    payment: {
        include: {
            membership: {
                include: {
                    member: {
                        select: {
                            id: true,
                            name: true,
                            phone: true,
                            email: true
                        }
                    },
                    plan: {
                        select: {
                            id: true,
                            name: true,
                            duration: true,
                            price: true
                        }
                    }
                }
            }
        }
    }
};

function requireGymId(user) {
    if (!user?.gymId) {
        throw new HttpError(403, "Gym access is required.", "GYM_ACCESS_REQUIRED");
    }

    return user.gymId;
}

export async function listReceipts({ user, query }) {
    const gymId = requireGymId(user);
    const page = Math.max(1, Number.parseInt(query.page || "1", 10) || 1);
    const limit = Math.min(100, Math.max(1, Number.parseInt(query.limit || "20", 10) || 20));

    const [receipts, total] = await Promise.all([
        prisma.receipt.findMany({
            where: { gymId },
            include: receiptInclude,
            orderBy: { issuedAt: "desc" },
            skip: (page - 1) * limit,
            take: limit
        }),
        prisma.receipt.count({ where: { gymId } })
    ]);

    return {
        data: receipts.map(serializeReceipt),
        pagination: {
            page,
            limit,
            total,
            totalPages: Math.ceil(total / limit)
        }
    };
}

export async function getReceiptById({ user, receiptId }) {
    const gymId = requireGymId(user);
    const receipt = await prisma.receipt.findFirst({
        where: { id: receiptId, gymId },
        include: receiptInclude
    });

    if (!receipt) {
        throw new HttpError(404, "Receipt not found.", "RECEIPT_NOT_FOUND");
    }

    return serializeReceipt(receipt);
}

export async function generateReceiptPdf({ user, receiptId }) {
    const gymId = requireGymId(user);
    const receipt = await prisma.receipt.findFirst({
        where: { id: receiptId, gymId },
        include: receiptInclude
    });

    if (!receipt) {
        throw new HttpError(404, "Receipt not found.", "RECEIPT_NOT_FOUND");
    }

    if (receipt.payment.status !== "PAID") {
        throw new HttpError(
            409,
            "A receipt PDF can only be generated for a successful payment.",
            "PAYMENT_NOT_SUCCESSFUL"
        );
    }

    const data = serializeReceipt(receipt);
    const amountPaise = decimalToPaise(receipt.payment.amount);

    return new Promise((resolve, reject) => {
        const document = new PDFDocument({
            size: "A4",
            margin: 54,
            info: {
                Title: `Receipt ${data.receiptNumber}`,
                Author: data.gym?.name || "Gym Management SaaS"
            }
        });
        const chunks = [];

        document.on("data", chunk => chunks.push(chunk));
        document.on("error", reject);
        document.on("end", () => resolve(Buffer.concat(chunks)));

        document
            .fontSize(20)
            .text(data.gym?.name || "Gym Payment Receipt", { align: "left" });
        document.moveDown(0.25);
        document
            .fontSize(10)
            .fillColor("#555555")
            .text("Payment Receipt", { align: "left" });

        if (data.gym?.address) {
            document.text(data.gym.address);
        }

        document.moveDown(1.2);
        document.fillColor("#111111").fontSize(11);
        document.text(`Receipt number: ${data.receiptNumber}`);
        document.text(`Issue date: ${formatDate(data.issuedAt)}`);
        document.text(`Member name: ${data.member?.name || "-"}`);
        document.text(`Plan: ${data.plan?.name || "-"}`);
        document.text(`Amount: ${formatInr(amountPaise)}`);
        document.text(`Payment method: ${data.paymentMethod || "-"}`);
        document.text(`Transaction reference: ${data.transactionReference || "-"}`);

        document.moveDown(1.5);
        document
            .fontSize(10)
            .fillColor("#555555")
            .text("This receipt was generated automatically after verified payment finalization.");

        document.end();
    });
}

export { serializeReceipt };
