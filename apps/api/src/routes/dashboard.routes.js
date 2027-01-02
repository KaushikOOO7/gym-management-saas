import express from "express";
import { authenticate, authorize } from "../middleware/auth.middleware.js";
import {
    getDashboardOverview,
    globalSearch,
    getReportSummary,
    exportPaymentsCsv
} from "../controllers/dashboard.controller.js";

const router = express.Router();

router.use(authenticate);

router.get("/overview", authorize("OWNER", "MANAGER", "STAFF"), getDashboardOverview);
router.get("/search", authorize("OWNER", "MANAGER", "STAFF"), globalSearch);
router.get("/reports/summary", authorize("OWNER", "MANAGER"), getReportSummary);
router.get("/reports/payments.csv", authorize("OWNER", "MANAGER"), exportPaymentsCsv);

export default router;
