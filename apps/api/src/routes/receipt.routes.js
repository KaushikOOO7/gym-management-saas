import express from "express";

import {
    downloadReceiptPdf,
    getReceipt,
    getReceipts
} from "../controllers/receipt.controller.js";

import {
    authenticate,
    authorize,
    requireGymAccess
} from "../middleware/auth.middleware.js";

const router = express.Router();

router.use(authenticate);
router.use(authorize("OWNER", "MANAGER", "STAFF"));
router.use(requireGymAccess);

router.get("/", getReceipts);
router.get("/:receiptId", getReceipt);
router.get("/:receiptId/pdf", downloadReceiptPdf);

export default router;
