import { sendError } from "../utils/http-error.js";
import { handleRazorpayWebhook } from "../services/razorpay-webhook.service.js";

export const razorpayWebhook = async (req, res) => {
    try {
        const result = await handleRazorpayWebhook({
            rawBody: req.body,
            signature: req.headers["x-razorpay-signature"],
            headers: req.headers
        });

        return res.status(200).json(result);
    } catch (error) {
        return sendError(res, error, "Razorpay webhook error");
    }
};
