import express from "express";

import {
    registerOwner,
    loginMember,
    loginOwner
} from "../controllers/auth.controller.js";

const router = express.Router();

router.post("/register-owner", registerOwner);
router.post("/login", loginOwner);
router.post("/member-login", loginMember);

export default router;