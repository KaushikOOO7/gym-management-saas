import express from "express";

import {
    createMember,
    getMembers,
    getMemberById,
    updateMember
} from "../controllers/member.controller.js";

import {
    authenticate,
    authorize
} from "../middleware/auth.middleware.js";

const router = express.Router();

// All member routes require authentication
router.use(authenticate);
router.use(authorize("OWNER", "MANAGER", "STAFF"));

router.post("/", createMember);
router.get("/", getMembers);
router.get("/:id", getMemberById);
router.patch("/:id", updateMember);

export default router;