import express from "express";

import { razorpayWebhook } from "../controllers/webhook.controller.js";

const router = express.Router();

router.post(
    "/razorpay",
    express.raw({
        type: "application/json",
        limit: "1mb"
    }),
    razorpayWebhook
);

export default router;
