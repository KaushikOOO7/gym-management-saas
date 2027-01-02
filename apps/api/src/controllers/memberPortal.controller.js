import QRCode from "qrcode";
import { getTodayIndiaUtcDate } from "../utils/payment.helpers.js";
import { buildUpiDetails } from "../services/payment.service.js";
import crypto from "node:crypto";
import { prisma } from "../config/prisma.js";
import { signQrPayload } from "./attendance.controller.js";

async function resolveMemberForUser(userId, gymId) {
    return prisma.member.findFirst({
        where: { userId, gymId, status: "ACTIVE" },
        include: {
            gym: { select: { id: true, name: true, phone: true, address: true, currency: true } }
        }
    });
}

export const getMemberPortalHome = async (req, res) => {
    try {
        const member = await resolveMemberForUser(req.user.userId, req.user.gymId);
        if (!member) {
            return res.status(404).json({ success: false, message: "Member profile not found." });
        }

        const now = getTodayIndiaUtcDate();
        const [activeMembership, latestMembership, recentAttendance, pendingPayments] = await Promise.all([
            prisma.membership.findFirst({
                where: { gymId: member.gymId, memberId: member.id, status: "ACTIVE", startDate: { lte: now }, endDate: { gte: now } },
                include: { plan: true },
                orderBy: { endDate: "desc" }
            }),
            prisma.membership.findFirst({
                where: { gymId: member.gymId, memberId: member.id },
                include: { plan: true },
                orderBy: { createdAt: "desc" }
            }),
            prisma.attendance.findMany({
                where: { gymId: member.gymId, memberId: member.id },
                select: { id: true, checkIn: true, checkOut: true, method: true },
                orderBy: { checkIn: "desc" },
                take: 10
            }),
            prisma.payment.findMany({
                where: { gymId: member.gymId, status: "PENDING", membership: { memberId: member.id } },
                orderBy: { createdAt: "desc" }
            })
        ]);

        const current = activeMembership || latestMembership;
        if (current?.status === "ACTIVE" && !activeMembership) {
            current.status = current.startDate > now ? "UPCOMING" : "EXPIRED";
        }
        const remainingDays = activeMembership
            ? Math.max(0, Math.ceil((activeMembership.endDate.getTime() - now.getTime()) / (1000 * 60 * 60 * 24)))
            : 0;

        return res.json({
            success: true,
            data: {
                member: {
                    id: member.id,
                    name: member.name,
                    email: member.email,
                    phone: member.phone,
                    status: member.status
                },
                gym: member.gym,
                membership: current,
                remainingDays,
                recentAttendance,
                pendingPaymentsCount: pendingPayments.length
            }
        });
    } catch (error) {
        console.error("getMemberPortalHome error:", error?.code || error?.name);
        return res.status(500).json({ success: false, message: "Failed to load member home." });
    }
};

export const getMemberDigitalPass = async (req, res) => {
    try {
        const member = await resolveMemberForUser(req.user.userId, req.user.gymId);
        if (!member) {
            return res.status(404).json({ success: false, message: "Member profile not found." });
        }

        const exp = Date.now() + 120 * 1000;
        const token = signQrPayload({
            gymId: member.gymId,
            memberId: member.id,
            exp,
            nonce: crypto.randomBytes(16).toString("hex")
        });

        return res.json({
            success: true,
            data: {
                token,
                qrImageDataUrl: await QRCode.toDataURL(token, { width: 480, margin: 4 }),
                expiresAt: new Date(exp).toISOString(),
                gymName: member.gym.name,
                memberName: member.name
            }
        });
    } catch (error) {
        console.error("getMemberDigitalPass error:", error?.code || error?.name);
        return res.status(500).json({ success: false, message: "Failed to generate digital pass." });
    }
};

export const getMemberAttendanceHistory = async (req, res) => {
    try {
        const member = await resolveMemberForUser(req.user.userId, req.user.gymId);
        if (!member) {
            return res.status(404).json({ success: false, message: "Member profile not found." });
        }

        const records = await prisma.attendance.findMany({
            where: { gymId: member.gymId, memberId: member.id },
            select: { id: true, checkIn: true, checkOut: true, method: true },
                orderBy: { checkIn: "desc" },
            take: 60
        });

        return res.json({ success: true, data: records });
    } catch (error) {
        console.error("getMemberAttendanceHistory error:", error?.code || error?.name);
        return res.status(500).json({ success: false, message: "Failed to load attendance history." });
    }
};

export const getMemberPayments = async (req, res) => {
    try {
        const member = await resolveMemberForUser(req.user.userId, req.user.gymId);
        if (!member) {
            return res.status(404).json({ success: false, message: "Member profile not found." });
        }

        const payments = await prisma.payment.findMany({
            where: { gymId: member.gymId, membership: { memberId: member.id } },
            select: {
                id: true, paymentMethod: true, amount: true, currency: true, status: true, paidAt: true, createdAt: true,
                membership: { select: { plan: { select: { name: true, duration: true } } } },
                receipt: { select: { id: true, receiptNumber: true, issuedAt: true } }
            },
            orderBy: { createdAt: "desc" }
        });

        if (payments.some(p => p.status === "PENDING" && p.paymentMethod === "UPI")) {
            const settings = await prisma.paymentSettings.findUnique({ where: { gymId: member.gymId } });
            if (settings?.upiEnabled) {
                for (const payment of payments) {
                    if (payment.status === "PENDING" && payment.paymentMethod === "UPI") {
                        payment.upi = await buildUpiDetails(payment, settings);
                    }
                }
            }
        }
        return res.json({ success: true, data: payments });
    } catch (error) {
        console.error("getMemberPayments error:", error?.code || error?.name);
        return res.status(500).json({ success: false, message: "Failed to load payments." });
    }
};

export const getMemberAvailablePlans = async (req, res) => {
    try {
        const member = await resolveMemberForUser(req.user.userId, req.user.gymId);
        if (!member) {
            return res.status(404).json({ success: false, message: "Member profile not found." });
        }

        const plans = await prisma.membershipPlan.findMany({
            where: { gymId: member.gymId },
            orderBy: { price: "asc" }
        });

        return res.json({ success: true, data: plans });
    } catch (error) {
        console.error("getMemberAvailablePlans error:", error?.code || error?.name);
        return res.status(500).json({ success: false, message: "Failed to load plans." });
    }
};
