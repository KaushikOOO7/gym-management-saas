import { getTodayIndiaUtcDate } from "../utils/payment.helpers.js";
import crypto from "node:crypto";
import { prisma } from "../config/prisma.js";
import { emitGymEvent } from "../services/events.service.js";
import { recordAuditLog } from "../services/audit.service.js";

const QR_TTL_SECONDS = 120;
const DUPLICATE_WINDOW_MS = 4 * 60 * 60 * 1000; // 4 hours

function getQrSigningSecret() {
    const secret = process.env.QR_SIGNING_SECRET || process.env.JWT_SECRET;
    if (!secret) throw new Error("A signing key is required.");
    return secret;
}

function signQrPayload(payload) {
    const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
    const sig = crypto
        .createHmac("sha256", getQrSigningSecret())
        .update(encoded)
        .digest("base64url");
    return `${encoded}.${sig}`;
}

function verifyQrToken(token) {
    if (!token || typeof token !== "string" || token.split(".").length !== 2) {
        return { valid: false, reason: "INVALID_FORMAT" };
    }
    const [encoded, sig] = token.split(".");
    const expectedSig = crypto
        .createHmac("sha256", getQrSigningSecret())
        .update(encoded)
        .digest("base64url");

    const sigBuf = Buffer.from(sig);
    const expBuf = Buffer.from(expectedSig);
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
        return { valid: false, reason: "INVALID_SIGNATURE" };
    }

    try {
        const payload = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
        if (typeof payload.gymId !== "string" || typeof payload.memberId !== "string" || !Number.isSafeInteger(payload.exp)) {
            return { valid: false, reason: "INVALID_PAYLOAD" };
        }
        if (Date.now() >= payload.exp) {
            return { valid: false, reason: "TOKEN_EXPIRED" };
        }
        if (typeof payload.nonce !== "string" || !payload.nonce || payload.exp > Date.now() + QR_TTL_SECONDS * 1000) {
            return { valid: false, reason: "INVALID_PAYLOAD" };
        }
        return { valid: true, payload };
    } catch {
        return { valid: false, reason: "INVALID_PAYLOAD" };
    }
}

async function performCheckIn({ gymId, memberId, method, recordedBy, notes = null }) {
    const result = await prisma.$transaction(async tx => {
        // Both manual entry and QR scans acquire this lock before reading the duplicate window.
        await tx.$queryRaw`SELECT "id" FROM "Member" WHERE "id" = ${memberId} AND "gymId" = ${gymId} FOR UPDATE`;
        const today = getTodayIndiaUtcDate();
        const member = await tx.member.findFirst({
            where: { id: memberId, gymId },
            include: {
                memberships: {
                    where: {
                        gymId,
                        status: "ACTIVE",
                        startDate: { lte: today }, endDate: { gte: today }
                    },
                    orderBy: { endDate: "desc" },
                    take: 1,
                    include: { plan: { select: { name: true } } }
                }
            }
        });

        if (!member) {
            return { ok: false, status: 404, code: "MEMBER_NOT_FOUND", message: "Member not found in this gym." };
        }

        if (member.status !== "ACTIVE") {
            return { ok: false, status: 403, code: "MEMBER_ARCHIVED", message: "Member account is archived." };
        }

        const activeMembership = member.memberships[0];
        if (!activeMembership) {
            return {
                ok: false,
                status: 403,
                code: "NO_ACTIVE_MEMBERSHIP",
                message: "Member does not have an active, unexpired membership."
            };
        }

        const duplicateCutoff = new Date(Date.now() - DUPLICATE_WINDOW_MS);
        const recentCheckIn = await tx.attendance.findFirst({
            where: {
                gymId,
                memberId,
                checkIn: { gte: duplicateCutoff }
            },
            orderBy: { checkIn: "desc" }
        });

        if (recentCheckIn) {
            return {
                ok: false,
                status: 409,
                code: "DUPLICATE_CHECK_IN",
                message: "Member already checked in recently."
            };
        }

        const attendance = await tx.attendance.create({
            data: {
                gymId,
                memberId,
                method,
                recordedBy,
                notes
            },
            include: {
                member: { select: { id: true, name: true, phone: true } }
            }
        });

        return {
            ok: true,
            status: 201,
            data: {
                attendance,
                membership: {
                    id: activeMembership.id,
                    planName: activeMembership.plan?.name || null,
                    endDate: activeMembership.endDate
                }
            }
        };
    });
    if (!result.ok) return result;
    const { attendance } = result.data;
    emitGymEvent(gymId, "attendance.checkin", {
        attendanceId: attendance.id,
        memberId: memberId,
        memberName: attendance.member.name,
        method,
        checkIn: attendance.checkIn
    });

    await recordAuditLog({
        gymId,
        actorId: recordedBy,
        action: "ATTENDANCE_CHECK_IN",
        entityType: "Attendance",
        entityId: attendance.id,
        metadata: { memberId, method, notes }
    });

    return result;
}

export const issueMemberQrToken = async (req, res) => {
    try {
        const gymId = req.user.gymId;
        const { memberId } = req.params;

        const member = await prisma.member.findFirst({
            where: { id: memberId, gymId, status: "ACTIVE",
                ...(req.user.role === "MEMBER" ? { userId: req.user.userId } : {}) },
            select: { id: true, name: true }
        });

        if (!member) {
            return res.status(404).json({ success: false, message: "Member not found." });
        }

        const exp = Date.now() + QR_TTL_SECONDS * 1000;
        const token = signQrPayload({
            gymId,
            memberId: member.id,
            exp,
            nonce: crypto.randomBytes(16).toString("hex")
        });

        return res.json({
            success: true,
            data: {
                token,
                expiresAt: new Date(exp).toISOString(),
                ttlSeconds: QR_TTL_SECONDS
            }
        });
    } catch (error) {
        console.error("issueMemberQrToken error:", error?.code || error?.name);
        return res.status(500).json({ success: false, message: "Failed to issue QR token." });
    }
};

export const scanQrCheckIn = async (req, res) => {
    try {
        const gymId = req.user.gymId;
        const { token } = req.body;

        const verified = verifyQrToken(token);
        if (!verified.valid) {
            return res.status(400).json({
                success: false,
                code: verified.reason,
                message: verified.reason === "TOKEN_EXPIRED"
                    ? "QR pass has expired. Please refresh the pass."
                    : "Invalid QR pass."
            });
        }

        if (verified.payload.gymId !== gymId) {
            return res.status(403).json({
                success: false,
                code: "TENANT_MISMATCH",
                message: "QR pass belongs to a different gym."
            });
        }

        const result = await performCheckIn({
            gymId,
            memberId: verified.payload.memberId,
            method: "QR",
            recordedBy: req.user.userId
        });

        if (!result.ok) {
            return res.status(result.status).json({
                success: false,
                code: result.code,
                message: result.message
            });
        }

        return res.status(201).json({
            success: true,
            message: "Check-in recorded successfully.",
            data: result.data
        });
    } catch (error) {
        console.error("scanQrCheckIn error:", error?.code || error?.name);
        return res.status(500).json({ success: false, message: "Failed to process QR check-in." });
    }
};

export const manualCheckIn = async (req, res) => {
    try {
        const gymId = req.user.gymId;
        const { memberId, notes } = req.body;

        if (!memberId) {
            return res.status(400).json({ success: false, message: "memberId is required." });
        }

        const result = await performCheckIn({
            gymId,
            memberId,
            method: "MANUAL",
            recordedBy: req.user.userId,
            notes: notes?.trim() || null
        });

        if (!result.ok) {
            return res.status(result.status).json({
                success: false,
                code: result.code,
                message: result.message
            });
        }

        return res.status(201).json({
            success: true,
            message: "Manual check-in recorded.",
            data: result.data
        });
    } catch (error) {
        console.error("manualCheckIn error:", error?.code || error?.name);
        return res.status(500).json({ success: false, message: "Failed to record manual check-in." });
    }
};

export const listAttendance = async (req, res) => {
    try {
        const gymId = req.user.gymId;
        const page = Math.max(1, Number.parseInt(req.query.page || "1", 10) || 1);
        const limit = Math.min(100, Math.max(1, Number.parseInt(req.query.limit || "25", 10) || 25));
        const memberId = req.query.memberId || undefined;

        const where = { gymId };
        if (memberId) where.memberId = memberId;

        if (req.query.from || req.query.to) {
            where.checkIn = {};
            if (req.query.from) where.checkIn.gte = new Date(req.query.from);
            if (req.query.to) where.checkIn.lte = new Date(req.query.to);
        }

        const [records, total] = await Promise.all([
            prisma.attendance.findMany({
                where,
                include: {
                    member: { select: { id: true, name: true, phone: true, email: true } }
                },
                orderBy: { checkIn: "desc" },
                skip: (page - 1) * limit,
                take: limit
            }),
            prisma.attendance.count({ where })
        ]);

        return res.json({
            success: true,
            data: {
                records,
                pagination: {
                    page,
                    limit,
                    total,
                    totalPages: Math.ceil(total / limit)
                }
            }
        });
    } catch (error) {
        console.error("listAttendance error:", error?.code || error?.name);
        return res.status(500).json({ success: false, message: "Failed to fetch attendance." });
    }
};

export const getAttendanceAnalytics = async (req, res) => {
    try {
        const gymId = req.user.gymId;
        const now = new Date();
        const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        const startOf7Days = new Date(startOfToday.getTime() - 6 * 24 * 60 * 60 * 1000);

        const [todayCount, weekRecords, totalActiveMembers] = await Promise.all([
            prisma.attendance.count({
                where: { gymId, checkIn: { gte: startOfToday } }
            }),
            prisma.attendance.findMany({
                where: { gymId, checkIn: { gte: startOf7Days } },
                select: { checkIn: true }
            }),
            prisma.membership.count({
                where: { gymId, status: "ACTIVE", startDate: { lte: getTodayIndiaUtcDate() }, endDate: { gte: getTodayIndiaUtcDate() } }
            })
        ]);

        const byDay = {};
        for (let i = 0; i < 7; i += 1) {
            const d = new Date(startOf7Days.getTime() + i * 24 * 60 * 60 * 1000);
            byDay[d.toISOString().slice(0, 10)] = 0;
        }
        for (const r of weekRecords) {
            const key = r.checkIn.toISOString().slice(0, 10);
            if (key in byDay) byDay[key] += 1;
        }

        return res.json({
            success: true,
            data: {
                todayCount,
                totalActiveMembers,
                attendanceRate: totalActiveMembers > 0
                    ? Math.min(100, Math.round((todayCount / totalActiveMembers) * 100))
                    : 0,
                dailyTrend: Object.entries(byDay).map(([date, count]) => ({ date, count }))
            }
        });
    } catch (error) {
        console.error("getAttendanceAnalytics error:", error?.code || error?.name);
        return res.status(500).json({ success: false, message: "Failed to fetch attendance analytics." });
    }
};

export { signQrPayload, verifyQrToken };
