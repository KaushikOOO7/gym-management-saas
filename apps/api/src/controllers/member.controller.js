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

        const member = await prisma.member.create({
            data: {
                gymId,
                name: name.trim(),
                email: email?.trim().toLowerCase() || null,
                phone: cleanPhone,
                dateOfBirth: dob,
                gender: gender || null
            }
        });

        return res.status(201).json({
            success: true,
            message: "Member registered successfully!",
            data: member
        });

    } catch (error) {
        console.error("Create member error:", error);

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
        console.error("Get members error:", error);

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
        console.error("Get member error:", error);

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
        console.error("Update member error:", error);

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
