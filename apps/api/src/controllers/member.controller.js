import { memberRegistered } from "../services/automation.service.js";
import bcrypt from "bcryptjs";
import { recordAuditLog } from "../services/audit.service.js";
import { HttpError, sendError } from "../utils/http-error.js";
import { prisma } from "../config/prisma.js";

const allowedGenders = ["MALE", "FEMALE", "OTHER"];

function validateGender(gender) {
    return gender == null || allowedGenders.includes(gender);
}

function validatePhone(phone) {
    return typeof phone === "string" &&
        /^\+?[0-9]{7,15}$/.test(phone);
}

// 1. Register member
export const createMember = async (req, res) => {
    try {
        const gymId = req.user.gymId;

        const {
            name,
            email,
            phone,
            dateOfBirth,
            gender
        } = req.body;

        if (!name?.trim() || !phone) {
            return res.status(400).json({
                success: false,
                message: "Member name and phone are required."
            });
        }

        const cleanPhone = phone.trim();

        if (!validatePhone(cleanPhone)) {
            return res.status(400).json({
                success: false,
                message: "Enter a valid phone number."
            });
        }

        if (!validateGender(gender)) {
            return res.status(400).json({
                success: false,
                message: "Invalid gender value."
            });
        }

        const dob = dateOfBirth ? new Date(dateOfBirth) : null;

        if (dob && Number.isNaN(dob.getTime())) {
            return res.status(400).json({
                success: false,
                message: "Invalid date of birth."
            });
        }

        const member = await prisma.$transaction(async tx => {
            const registered = await tx.member.create({
                data: {
                    gymId,
                    name: name.trim(),
                    email: email?.trim().toLowerCase() || null,
                    phone: cleanPhone,
                    dateOfBirth: dob,
                    gender: gender || null
                }
            });

            await memberRegistered(tx, registered);
            return registered;
        });
        await recordAuditLog({ gymId, actorId: req.user.userId, actorRole: req.user.role,
            action: "MEMBER_REGISTERED", entityType: "Member", entityId: member.id });

        return res.status(201).json({
            success: true,
            message: "Member registered successfully!",
            data: member
        });

    } catch (error) {
        console.error("Create member error:", error?.code || error?.name);

        if (error.code === "P2002") {
            return res.status(409).json({
                success: false,
                message: "This phone number is already registered in your gym."
            });
        }

        return res.status(500).json({
            success: false,
            message: "Unable to register member."
        });
    }
};


// 2. Get all members
export const getMembers = async (req, res) => {
    try {
        const gymId = req.user.gymId;
        const search = req.query.search?.trim();

        const page = Math.max(1, Number(req.query.page) || 1);
        const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 20));

        const where = {
            gymId,
            ...(search ? {
                OR: [
                    {
                        name: {
                            contains: search,
                            mode: "insensitive"
                        }
                    },
                    {
                        phone: {
                            contains: search
                        }
                    },
                    {
                        email: {
                            contains: search,
                            mode: "insensitive"
                        }
                    }
                ]
            } : {})
        };

        const [members, total] = await Promise.all([
            prisma.member.findMany({
                where,
                orderBy: {
                    createdAt: "desc"
                },
                skip: (page - 1) * limit,
                take: limit
            }),

            prisma.member.count({ where })
        ]);

        return res.status(200).json({
            success: true,
            data: members,
            pagination: {
                page,
                limit,
                total,
                totalPages: Math.ceil(total / limit)
            }
        });

    } catch (error) {
        console.error("Get members error:", error?.code || error?.name);

        return res.status(500).json({
            success: false,
            message: "Unable to fetch members."
        });
    }
};


// 3. Get one member
export const getMemberById = async (req, res) => {
    try {
        const member = await prisma.member.findFirst({
            where: {
                id: req.params.id,
                gymId: req.user.gymId
            }
        });

        if (!member) {
            return res.status(404).json({
                success: false,
                message: "Member not found."
            });
        }

        return res.json({
            success: true,
            data: member
        });

    } catch (error) {
        console.error("Get member error:", error?.code || error?.name);

        return res.status(500).json({
            success: false,
            message: "Unable to fetch member."
        });
    }
};


// 4. Update member
export const updateMember = async (req, res) => {
    try {
        const gymId = req.user.gymId;
        const { name, email, phone, dateOfBirth, gender } = req.body;

        const existing = await prisma.member.findFirst({
            where: {
                id: req.params.id,
                gymId
            }
        });

        if (!existing) {
            return res.status(404).json({
                success: false,
                message: "Member not found."
            });
        }

        const data = {};

        if (name !== undefined) {
            if (typeof name !== "string" || !name.trim()) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid member name."
                });
            }

            data.name = name.trim();
        }

        if (phone !== undefined) {
            if (!validatePhone(phone.trim())) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid phone number."
                });
            }

            data.phone = phone.trim();
        }

        if (email !== undefined) {
            data.email = email?.trim().toLowerCase() || null;
        }

        if (dateOfBirth !== undefined) {
            const dob = dateOfBirth ? new Date(dateOfBirth) : null;

            if (dob && Number.isNaN(dob.getTime())) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid date of birth."
                });
            }

            data.dateOfBirth = dob;
        }

        if (gender !== undefined) {
            if (!validateGender(gender)) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid gender."
                });
            }

            data.gender = gender || null;
        }

        const updated = await prisma.member.update({
            where: { id: existing.id },
            data
        });

        return res.json({
            success: true,
            message: "Member updated successfully!",
            data: updated
        });

    } catch (error) {
        console.error("Update member error:", error?.code || error?.name);

        if (error.code === "P2002") {
            return res.status(409).json({
                success: false,
                message: "Phone number already exists in this gym."
            });
        }

        return res.status(500).json({
            success: false,
            message: "Unable to update member."
        });
    }
};


// A gym must explicitly provision a new login. Never attach an existing account by email.
export async function enableMemberLogin(req, res) {
    const { gymId, userId, role } = req.user;
    try {
        const member = await prisma.member.findFirst({ where: { id: req.params.id, gymId } });
        if (!member) return res.status(404).json({ success: false, message: "Member not found." });
        if (!member.email || member.status !== "ACTIVE" || member.userId) {
            return res.status(409).json({ success: false, message: "An active member with an email and no existing login is required." });
        }
        const password = await bcrypt.hash(req.body.password, 12);
        await prisma.$transaction(async tx => {
            const user = await tx.user.create({
                data: { email: member.email.toLowerCase(), gymId, role: "MEMBER", name: member.name, password }
            });
            const linked = await tx.member.updateMany({
                where: { id: member.id, gymId, userId: null, email: member.email },
                data: { userId: user.id }
            });
            if (linked.count !== 1) throw new HttpError(409, "Member profile changed. Reload and retry.");
        });
        await recordAuditLog({ gymId, actorId: userId, actorRole: role, action: "MEMBER_LOGIN_CREATED",
            entityType: "Member", entityId: member.id });
        return res.status(201).json({ success: true, message: "Member login enabled." });
    } catch (error) {
        return sendError(res, error, "Member login");
    }
}
