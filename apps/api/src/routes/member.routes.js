import express from "express";

import {
    enableMemberLogin,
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
router.post("/:id/login", authorize("OWNER", "MANAGER"), enableMemberLogin);
router.patch("/:id", updateMember);

export default router;