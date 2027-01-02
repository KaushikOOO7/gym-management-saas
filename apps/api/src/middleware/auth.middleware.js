import { prisma } from "../config/prisma.js";
import jwt from "jsonwebtoken";

// ============================================
// AUTHENTICATION MIDDLEWARE
// ============================================

export const authenticate = async (req, res, next) => {
    try {
        // 1. Check Authorization header
        const authHeader = req.headers.authorization;

        if (!authHeader || !authHeader.startsWith("Bearer ")) {
            return res.status(401).json({
                success: false,
                message: "Authentication required. Please log in."
            });
        }

        // 2. Extract JWT token
        const token = authHeader.split(" ")[1];

        if (!token) {
            return res.status(401).json({
                success: false,
                message: "Authentication token is missing."
            });
        }

        // 3. Check JWT secret
        if (!process.env.JWT_SECRET) {
            console.error("JWT_SECRET is not configured.");

            return res.status(500).json({
                success: false,
                message: "Authentication service is not configured."
            });
        }

        // 4. Verify JWT token
        const decoded = jwt.verify(
            token,
            process.env.JWT_SECRET, { algorithms: ["HS256"] }
        );

        // 5. Validate token payload
        if (
            !decoded ||
            typeof decoded !== "object" ||
            typeof decoded.sub !== "string" || !decoded.gymId || !decoded.exp ||
            !decoded.role
        ) {
            return res.status(401).json({
                success: false,
                message: "Invalid authentication token."
            });
        }

        const account = await prisma.user.findUnique({
            where: { id: decoded.sub },
            select: { gymId: true, role: true, name: true }
        });
        if (!account || account.gymId !== decoded.gymId || account.role !== decoded.role) {
            return res.status(401).json({ success: false, message: "Session changed. Please sign in again." });
        }
        if (account.role === "MEMBER" && !await prisma.member.findFirst({
            where: { userId: decoded.sub, gymId: account.gymId, status: "ACTIVE" },
            select: { id: true }
        })) {
            return res.status(403).json({ success: false, message: "Member access is inactive." });
        }
        req.user = {
            userId: decoded.sub,
            name: account.name,
            gymId: decoded.gymId || null,
            role: decoded.role,
            expiresAt: decoded.exp * 1000
        };

        // 7. Continue to controller
        next();

    } catch (error) {

        if (error.name === "TokenExpiredError") {
            return res.status(401).json({
                success: false,
                message: "Session expired. Please log in again."
            });
        }

        if (error.name === "JsonWebTokenError") {
            return res.status(401).json({
                success: false,
                message: "Invalid authentication token."
            });
        }

        console.error("Authentication error:", error?.code || error?.name);

        return res.status(500).json({
            success: false,
            message: "Authentication failed."
        });
    }
};


// ============================================
// ROLE AUTHORIZATION MIDDLEWARE
// ============================================

export const authorize = (...allowedRoles) => {

    return (req, res, next) => {

        // Check authenticated user
        if (!req.user) {
            return res.status(401).json({
                success: false,
                message: "Please authenticate first."
            });
        }

        // Check user role
        if (!allowedRoles.includes(req.user.role)) {
            return res.status(403).json({
                success: false,
                message: "You do not have permission to access this resource."
            });
        }

        next();
    };
};


// ============================================
// GYM ACCESS MIDDLEWARE
// ============================================

export const requireGymAccess = (req, res, next) => {

    if (!req.user || !req.user.gymId) {
        return res.status(403).json({
            success: false,
            message: "Gym access is required."
        });
    }

    next();
};