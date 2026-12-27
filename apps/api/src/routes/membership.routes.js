import express from "express";

import {
    createPlan,
    getPlans,
    getPlanById,
    updatePlan
} from "../controllers/membership.controller.js";

import {
    authenticate,
    authorize,
    requireGymAccess
} from "../middleware/auth.middleware.js";

const router = express.Router();

// Authentication and authorization
router.use(authenticate);
router.use(authorize("OWNER", "MANAGER"));
router.use(requireGymAccess);

// Membership plan APIs
router.post("/", createPlan);
router.get("/", getPlans);
router.get("/:id", getPlanById);
router.patch("/:id", updatePlan);

export default router;