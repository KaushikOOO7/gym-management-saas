import express from "express";
import { authenticate, authorize } from "../middleware/auth.middleware.js";
import {
    issueMemberQrToken,
    scanQrCheckIn,
    manualCheckIn,
    listAttendance,
    getAttendanceAnalytics
} from "../controllers/attendance.controller.js";

const router = express.Router();

router.use(authenticate);

router.get("/", authorize("OWNER", "MANAGER", "STAFF", "TRAINER"), listAttendance);
router.get("/analytics", authorize("OWNER", "MANAGER", "STAFF", "TRAINER"), getAttendanceAnalytics);
router.get("/qr-token/:memberId", authorize("OWNER", "MANAGER", "STAFF", "MEMBER"), issueMemberQrToken);
router.post("/scan", authorize("OWNER", "MANAGER", "STAFF", "TRAINER"), scanQrCheckIn);
router.post("/manual", authorize("OWNER", "MANAGER", "STAFF"), manualCheckIn);

export default router;
