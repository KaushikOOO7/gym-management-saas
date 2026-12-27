import express from "express";

import {
    assignMembership,
    getMemberships
} from "../controllers/membership.controller.js";

import {
    authenticate,
    authorize,
    requireGymAccess
} from "../middleware/auth.middleware.js";

const router = express.Router();

router.use(authenticate);
router.use(authorize("OWNER", "MANAGER"));
router.use(requireGymAccess);

router.post("/assign", assignMembership);
router.get("/", getMemberships);

export default router;