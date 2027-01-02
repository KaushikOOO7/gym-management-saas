import { sendError } from "../utils/http-error.js";
import {
    dispatchNotificationEvent,
    dispatchPendingNotifications
} from "../services/notification.service.js";

export const dispatchNotifications = async (req, res) => {
    try {
        const results = await dispatchPendingNotifications(20, req.user.gymId);

        return res.status(200).json({
            success: true,
            message: "Pending notifications processed.",
            data: results
        });
    } catch (error) {
        return sendError(res, error, "Dispatch notifications error");
    }
};

export const retryNotification = async (req, res) => {
    try {
        const result = await dispatchNotificationEvent(
            req.params.eventId,
            req.user.gymId
        );

        return res.status(200).json({
            success: true,
            message: result.configured
                ? "Notification delivery attempted."
                : "Notification provider is not configured; event remains pending.",
            data: result
        });
    } catch (error) {
        return sendError(res, error, "Retry notification error");
    }
};
