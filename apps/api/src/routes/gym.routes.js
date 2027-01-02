import express from "express";
import { authenticate, authorize } from "../middleware/auth.middleware.js";
import {
    getGymProfile,
    updateGymProfile,
    listStaff,
    changeStaffRole,
    createStaff,
    listAuditLogs
} from "../controllers/gym.controller.js";

const router = express.Router();

router.use(authenticate);

router.get("/profile", authorize("OWNER", "MANAGER", "STAFF", "TRAINER"), getGymProfile);
router.put("/profile", authorize("OWNER"), updateGymProfile);
router.get("/staff", authorize("OWNER", "MANAGER"), listStaff);
router.post("/staff", authorize("OWNER"), createStaff);
router.patch("/staff/:id", authorize("OWNER"), changeStaffRole);
router.get("/audit-logs", authorize("OWNER", "MANAGER"), listAuditLogs);

export default router;
