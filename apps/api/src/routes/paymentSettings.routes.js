import express from "express";

import {
    getPaymentSettings,
    updatePaymentSettings
} from "../controllers/paymentSettings.controller.js";

import {
    authenticate,
    authorize,
    requireGymAccess
} from "../middleware/auth.middleware.js";

const router = express.Router();

router.use(authenticate);
router.use(authorize("OWNER", "MANAGER"));
router.use(requireGymAccess);

router.get("/", getPaymentSettings);
router.put("/", updatePaymentSettings);

export default router;
