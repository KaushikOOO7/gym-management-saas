import express from "express";
import { authenticate, authorize } from "../middleware/auth.middleware.js";
import { subscribeToGymEvents } from "../services/events.service.js";

const router = express.Router();

router.get("/", authenticate, authorize("OWNER", "MANAGER", "STAFF"), (req, res) => {
    const gymId = req.user.gymId;
    if (!gymId) {
        return res.status(403).json({ success: false, message: "Tenant context required." });
    }

    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");
    res.flushHeaders?.();

    const unsubscribe = subscribeToGymEvents(gymId, res);
    const expiry = setTimeout(() => res.end(), Math.min(2_147_483_647, req.user.expiresAt - Date.now()));
    res.on("close", () => { clearTimeout(expiry); unsubscribe(); });
});

export default router;
