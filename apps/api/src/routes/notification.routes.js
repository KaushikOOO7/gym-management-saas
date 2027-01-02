import express from "express";

import {
    dispatchNotifications,
    retryNotification
} from "../controllers/notification.controller.js";

import {
    authenticate,
    authorize,
    requireGymAccess
} from "../middleware/auth.middleware.js";

const router = express.Router();

router.use(authenticate);
router.use(authorize("OWNER", "MANAGER"));
router.use(requireGymAccess);

router.post("/dispatch", dispatchNotifications);
router.post("/:eventId/retry", retryNotification);

export default router;
