import express from "express";
import { authenticate, authorize } from "../middleware/auth.middleware.js";
import {
    getMemberPortalHome,
    getMemberDigitalPass,
    getMemberAttendanceHistory,
    getMemberPayments,
    getMemberAvailablePlans
} from "../controllers/memberPortal.controller.js";

const router = express.Router();

router.use(authenticate);
router.use(authorize("MEMBER"));

router.get("/me", getMemberPortalHome);
router.get("/pass", getMemberDigitalPass);
router.get("/attendance", getMemberAttendanceHistory);
router.get("/payments", getMemberPayments);
router.get("/plans", getMemberAvailablePlans);

export default router;
