import "dotenv/config";

import express from "express";
import cors from "cors";
import { validateRequest } from "./middleware/validate.middleware.js";
import helmet from "helmet";
import { prisma } from "./config/prisma.js";

import authRoutes from "./routes/auth.routes.js";
import memberRoutes from "./routes/member.routes.js";
import membershipRoutes from "./routes/membership.routes.js";
import subscriptionRoutes from "./routes/subscription.routes.js";
import paymentSettingsRoutes from "./routes/paymentSettings.routes.js";
import paymentRoutes from "./routes/payment.routes.js";
import webhookRoutes from "./routes/webhook.routes.js";
import receiptRoutes from "./routes/receipt.routes.js";
import notificationRoutes from "./routes/notification.routes.js";
import attendanceRoutes from "./routes/attendance.routes.js";
import automationRoutes from "./routes/automation.routes.js";
import dashboardRoutes from "./routes/dashboard.routes.js";
import eventsRoutes from "./routes/events.routes.js";
import gymRoutes from "./routes/gym.routes.js";
import memberPortalRoutes from "./routes/memberPortal.routes.js";
import { createRateLimiter } from "./middleware/rateLimit.middleware.js";

const app = express();

app.use(helmet());
const allowedOrigins = (process.env.WEB_ORIGINS ?? (process.env.NODE_ENV === "production"
    ? "" : "http://localhost:3000,http://127.0.0.1:3000")).split(",").map(origin => origin.trim()).filter(Boolean);
app.use(cors({ origin: allowedOrigins }));

app.use("/api/webhooks", webhookRoutes);
app.use(express.json({ limit: "1mb" }));
app.use("/api", validateRequest);

app.use("/api/auth", createRateLimiter({ windowMs: 60_000, max: 30, keyPrefix: "auth" }), authRoutes);
app.use("/api/members", memberRoutes);
app.use("/api/membership-plans", membershipRoutes);
app.use("/api/memberships", subscriptionRoutes);
app.use("/api/payment-settings", paymentSettingsRoutes);
app.use("/api/payments", paymentRoutes);
app.use("/api/receipts", receiptRoutes);
app.use("/api/notifications", notificationRoutes);
app.use("/api/attendance", attendanceRoutes);
app.use("/api/automations", automationRoutes);
app.use("/api/dashboard", dashboardRoutes);
app.use("/api/events", eventsRoutes);
app.use("/api/gyms", gymRoutes);
app.use("/api/member-portal", memberPortalRoutes);

app.get("/", (req, res) => {
    res.json({
        success: true,
        message: "Gym Management SaaS API is running!",
        version: "1.0.0"
    });
});

app.get("/api/health", async (req, res) => {
    try {
        await prisma.$queryRaw`SELECT 1`;

        res.status(200).json({
            success: true,
            api: "healthy",
            database: "connected"
        });
    } catch (error) {
        console.error("Database error:", error?.code || error?.name);

        res.status(503).json({
            success: false,
            api: "running",
            database: "disconnected"
        });
    }
});

app.use((error, req, res, next) => {
    if (error?.type === "entity.parse.failed") {
        return res.status(400).json({
            success: false,
            message: "Invalid JSON request body.",
            code: "INVALID_JSON"
        });
    }

    if (error?.type === "entity.too.large") {
        return res.status(413).json({
            success: false,
            message: "Request body is too large.",
            code: "PAYLOAD_TOO_LARGE"
        });
    }

    if (error instanceof SyntaxError) {
        return res.status(400).json({
            success: false,
            message: "Invalid request payload.",
            code: "INVALID_REQUEST"
        });
    }

    console.error("Unhandled server error:", error?.code || error?.name);

    if (res.headersSent) {
        return next(error);
    }

    return res.status(500).json({
        success: false,
        message: "Internal server error.",
        code: "INTERNAL_ERROR"
    });
});

const PORT = process.env.PORT || 5000;
const isMainModule = process.argv[1]
    && new URL(import.meta.url).pathname === new URL(`file://${process.argv[1]}`).pathname;

if (isMainModule) {
    app.listen(PORT, "0.0.0.0", () => {
        console.log(`Gym Management API running on http://0.0.0.0:${PORT}`);
    });

    if (
        process.env.NODE_ENV !== "test"
        && process.env.NOTIFICATION_WORKER_ENABLED === "true"
    ) {
        const { dispatchPendingNotifications } = await import("./services/notification.service.js");
        const intervalMs = Math.max(
            10000,
            Number.parseInt(process.env.NOTIFICATION_POLL_INTERVAL_MS || "60000", 10) || 60000
        );
        const { runScheduledWorkflows } = await import("./services/automation.service.js");
        let running = false;
        let nextSchedule = 0;
        const runWorker = async () => {
            if (running) return;
            running = true;
            try {
                if (Date.now() >= nextSchedule) {
                    await runScheduledWorkflows();
                    nextSchedule = Date.now() + 15 * 60_000;
                }
                await dispatchPendingNotifications(50);
            } catch (error) {
                console.error("Notification worker", error?.code || error?.name);
            } finally {
                running = false;
            }
        };
        runWorker();
        setInterval(runWorker, intervalMs).unref();
    }
}

export { app };
export default app;
