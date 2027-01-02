import express from "express";
import { authenticate, authorize } from "../middleware/auth.middleware.js";
import {
    getAutomations,
    updateAutomationConfig,
    runAutomationWorkflow
} from "../controllers/automation.controller.js";

const router = express.Router();

router.use(authenticate);

router.get("/", authorize("OWNER", "MANAGER"), getAutomations);
router.put("/:workflowKey", authorize("OWNER", "MANAGER"), updateAutomationConfig);
router.post("/:workflowKey/run", authorize("OWNER", "MANAGER"), runAutomationWorkflow);

export default router;
