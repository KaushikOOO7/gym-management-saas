import "dotenv/config";

import express from "express";
import cors from "cors";
import helmet from "helmet";

import { prisma } from "./config/prisma.js";

import authRoutes from "./routes/auth.routes.js";
import memberRoutes from "./routes/member.routes.js";
import membershipRoutes from "./routes/membership.routes.js";
import subscriptionRoutes from "./routes/subscription.routes.js";

const app = express();

// ======================================
// MIDDLEWARE
// ======================================

app.use(helmet());
app.use(cors());

// IMPORTANT: Parse JSON before registering routes
app.use(express.json());

// ======================================
// API ROUTES
// ======================================

app.use("/api/auth", authRoutes);

app.use("/api/members", memberRoutes);

app.use("/api/membership-plans", membershipRoutes);

app.use("/api/memberships", subscriptionRoutes);

// ======================================
// HOME ROUTE
// ======================================

app.get("/", (req, res) => {
    res.json({
        success: true,
        message: "Gym Management SaaS API is running!",
        version: "1.0.0"
    });
});

// ======================================
// DATABASE HEALTH CHECK
// ======================================

app.get("/api/health", async (req, res) => {
    try {
        await prisma.$queryRaw`SELECT 1`;

        res.status(200).json({
            success: true,
            api: "healthy",
            database: "connected"
        });

    } catch (error) {
        console.error("Database error:", error.message);

        res.status(503).json({
            success: false,
            api: "running",
            database: "disconnected"
        });
    }
});

// ======================================
// START SERVER
// ======================================

const PORT = process.env.PORT || 5000;

app.listen(PORT, () => {
    console.log(
        `Gym Management API running on http://localhost:${PORT}`
    );
});