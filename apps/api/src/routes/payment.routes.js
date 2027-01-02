import express from "express";

import {
    cancelPendingPayment,
    createPayment,
    getMemberPayments,
    getPayment,
    getPayments,
    rejectPendingPaymentClaim,
    verifyPendingPayment
} from "../controllers/payment.controller.js";

import {
    authenticate,
    authorize,
    requireGymAccess
} from "../middleware/auth.middleware.js";

const router = express.Router();

router.use(authenticate);
router.use(authorize("OWNER", "MANAGER", "STAFF"));
router.use(requireGymAccess);

router.post("/", createPayment);
router.get("/", getPayments);
router.get("/member/:memberId", getMemberPayments);
router.get("/:paymentId", getPayment);
router.post("/:paymentId/cancel", cancelPendingPayment);
router.post("/:paymentId/verify", verifyPendingPayment);
router.post("/:paymentId/reject", rejectPendingPaymentClaim);

export default router;
