import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { randomUUID } from "node:crypto";
import { prisma } from "../config/prisma.js";

// ============================================
// OWNER REGISTRATION
// ============================================

export const registerOwner = async (req, res) => {
    try {
        const {
            gymName,
            ownerName,
            email,
            password,
            phone,
            address
        } = req.body;

        // Validate required fields
        if (!gymName || !ownerName || !email || !password) {
            return res.status(400).json({
                success: false,
                message: "Please provide all required fields."
            });
        }

        const normalizedEmail = email.trim().toLowerCase();

        if (password.length < 12) {
            return res.status(400).json({
                success: false,
                message: "Password must contain at least 12 characters."
            });
        }

        // Check existing owner
        const existingUser = await prisma.user.findUnique({
            where: { email: normalizedEmail }
        });

        if (existingUser) {
            return res.status(409).json({
                success: false,
                message: "This email is already registered."
            });
        }

        // Hash password
        const hashedPassword = await bcrypt.hash(password, 12);

        // Generate unique gym slug
        const slug = `${gymName
            .trim()
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, "-")
            .replace(/^-|-$/g, "")}-${randomUUID().slice(0, 8)}`;

        // Create gym and owner together
        const result = await prisma.$transaction(async (tx) => {

            const gym = await tx.gym.create({
                data: {
                    name: gymName.trim(),
                    slug,
                    email: normalizedEmail,
                    phone: phone?.trim() || null,
                    address: address?.trim() || null
                }
            });

            const owner = await tx.user.create({
                data: {
                    name: ownerName.trim(),
                    email: normalizedEmail,
                    password: hashedPassword,
                    role: "OWNER",
                    gymId: gym.id
                },
                select: {
                    id: true,
                    name: true,
                    email: true,
                    role: true,
                    gymId: true,
                    createdAt: true
                }
            });

            return { gym, owner };
        });

        return res.status(201).json({
            success: true,
            message: "Gym and owner registered successfully!",
            data: result
        });

    } catch (error) {
        console.error("Registration error:", error?.code || error?.name);

        if (error.code === "P2002") {
            return res.status(409).json({
                success: false,
                message: "This email or gym identifier already exists."
            });
        }

        return res.status(500).json({
            success: false,
            message: "Internal server error."
        });
    }
};


// ============================================
// OWNER LOGIN
// ============================================

export const loginOwner = (req, res) => login(req, res, ["OWNER", "MANAGER", "STAFF", "TRAINER"]);
export const loginMember = (req, res) => login(req, res, ["MEMBER"]);

async function login(req, res, roles) {
    try {
        const { email, password } = req.body;

        if (!email || !password) {
            return res.status(400).json({
                success: false,
                message: "Email and password are required."
            });
        }

        if (!process.env.JWT_SECRET) {
            throw new Error("JWT_SECRET is not configured.");
        }

        const normalizedEmail = email.trim().toLowerCase();

        // Look up the normalized login address
        const user = await prisma.user.findUnique({
            where: { email: normalizedEmail }
        });

        if (!user?.gymId || !roles.includes(user.role)) {
            return res.status(401).json({
                success: false,
                message: "Invalid email or password."
            });
        }

        // Verify password
        const passwordMatch = await bcrypt.compare(
            password,
            user.password
        );

        if (!passwordMatch || (user.role === "MEMBER" && !await prisma.member.findFirst({
            where: { gymId: user.gymId, userId: user.id, status: "ACTIVE" }, select: { id: true }
        }))) {
            return res.status(401).json({
                success: false,
                message: "Invalid email or password."
            });
        }

        // Generate JWT token
        const token = jwt.sign(
            {
                sub: user.id,
                gymId: user.gymId,
                role: user.role
            },
            process.env.JWT_SECRET,
            {
                expiresIn: process.env.JWT_EXPIRES_IN || "1h"
            }
        );

        return res.status(200).json({
            success: true,
            message: "Login successful.",
            data: {
                token,
                user: {
                    id: user.id,
                    name: user.name,
                    email: user.email,
                    role: user.role,
                    gymId: user.gymId
                }
            }
        });

    } catch (error) {
        console.error("Login error:", error?.code || error?.name);

        return res.status(500).json({
            success: false,
            message: "Unable to process login."
        });
    }
};