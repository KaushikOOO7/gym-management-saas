import bcrypt from "bcryptjs";
import { prisma } from "../config/prisma.js";
import { sendError } from "../utils/http-error.js";
import { recordAuditLog } from "../services/audit.service.js";

export const getGymProfile = async (req, res) => {
    try {
        const gym = await prisma.gym.findUnique({
            where: { id: req.user.gymId },
            select: {
                id: true,
                name: true,
                slug: true,
                email: true,
                phone: true,
                address: true,
                logoUrl: true,
                timezone: true,
                currency: true,
                createdAt: true,
                updatedAt: true
            }
        });

        if (!gym) {
            return res.status(404).json({ success: false, message: "Gym not found." });
        }

        return res.json({ success: true, data: gym, viewer: { role: req.user.role, name: req.user.name } });
    } catch (error) {
        console.error("getGymProfile error:", error?.code || error?.name);
        return res.status(500).json({ success: false, message: "Failed to load gym profile." });
    }
};

export const updateGymProfile = async (req, res) => {
    try {
        const gymId = req.user.gymId;
        const { name, email, phone, address, logoUrl, timezone, currency } = req.body;

        const updated = await prisma.gym.update({
            where: { id: gymId },
            data: {
                ...(name ? { name: name.trim() } : {}),
                ...(email !== undefined ? { email: email?.trim() || null } : {}),
                ...(phone !== undefined ? { phone: phone?.trim() || null } : {}),
                ...(address !== undefined ? { address: address?.trim() || null } : {}),
                ...(logoUrl !== undefined ? { logoUrl: logoUrl?.trim() || null } : {}),
                ...(timezone ? { timezone: timezone.trim() } : {}),
                ...(currency ? { currency: currency.trim().toUpperCase() } : {})
            }
        });

        await recordAuditLog({
            gymId,
            actorId: req.user.userId,
            actorRole: req.user.role,
            action: "GYM_PROFILE_UPDATED",
            entityType: "Gym",
            entityId: gymId
        });

        return res.json({ success: true, message: "Gym profile updated.", data: updated });
    } catch (error) {
        console.error("updateGymProfile error:", error?.code || error?.name);
        return res.status(500).json({ success: false, message: "Failed to update gym profile." });
    }
};

export const listStaff = async (req, res) => {
    try {
        const staff = await prisma.user.findMany({
            where: {
                gymId: req.user.gymId,
                role: { in: ["OWNER", "MANAGER", "STAFF", "TRAINER"] }
            },
            select: {
                id: true,
                name: true,
                email: true,
                role: true,
                createdAt: true
            },
            orderBy: { createdAt: "asc" }
        });

        return res.json({ success: true, data: staff });
    } catch (error) {
        console.error("listStaff error:", error?.code || error?.name);
        return res.status(500).json({ success: false, message: "Failed to load staff." });
    }
};

export const createStaff = async (req, res) => {
    try {
        const gymId = req.user.gymId;
        const { name, email, password, role } = req.body;

        if (!name || !email || !password || !role) {
            return res.status(400).json({ success: false, message: "name, email, password, and role are required." });
        }

        const allowedRoles = ["MANAGER", "STAFF", "TRAINER"];
        if (!allowedRoles.includes(role)) {
            return res.status(400).json({ success: false, message: "Invalid staff role." });
        }

        if (password.length < 12) {
            return res.status(400).json({ success: false, message: "Password must be at least 12 characters." });
        }

        const normalizedEmail = email.trim().toLowerCase();
        const existing = await prisma.user.findUnique({ where: { email: normalizedEmail } });
        if (existing) {
            return res.status(409).json({ success: false, message: "Email is already registered." });
        }

        const hashedPassword = await bcrypt.hash(password, 12);
        const staff = await prisma.user.create({
            data: {
                gymId,
                name: name.trim(),
                email: normalizedEmail,
                password: hashedPassword,
                role
            },
            select: { id: true, name: true, email: true, role: true, createdAt: true }
        });

        await recordAuditLog({
            gymId,
            actorId: req.user.userId,
            actorRole: req.user.role,
            action: "STAFF_CREATED",
            entityType: "User",
            entityId: staff.id,
            metadata: { role }
        });

        return res.status(201).json({ success: true, message: "Staff member created.", data: staff });
    } catch (error) {
        console.error("createStaff error:", error?.code || error?.name);
        return res.status(500).json({ success: false, message: "Failed to create staff member." });
    }
};

export const listAuditLogs = async (req, res) => {
    try {
        const logs = await prisma.auditLog.findMany({
            where: { gymId: req.user.gymId },
            orderBy: { createdAt: "desc" },
            take: 100
        });
        return res.json({ success: true, data: logs });
    } catch (error) {
        console.error("listAuditLogs error:", error?.code || error?.name);
        return res.status(500).json({ success: false, message: "Failed to load audit logs." });
    }
};

export async function changeStaffRole(req, res) {
    const { gymId, userId, role } = req.user;
    const { id } = req.params;
    try {
        const staff = await prisma.user.update({
            where: { id, gymId, role: { in: ["STAFF", "MANAGER", "TRAINER"] } },
            data: { role: req.body.role },
            select: { id: true, name: true, email: true, role: true }
        });
        await recordAuditLog({
            gymId, actorId: userId, actorRole: role, entityType: "User", entityId: id,
            action: "STAFF_ROLE_CHANGED", metadata: { role: staff.role }
        });
        return res.json({ success: true, data: staff });
    } catch (error) {
        return sendError(res, error, "Change staff role");
    }
}
