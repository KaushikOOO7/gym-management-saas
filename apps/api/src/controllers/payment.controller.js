import { sendError } from "../utils/http-error.js";
import {
    cancelPayment,
    createMembershipPayment,
    getMemberPaymentHistory,
    getPaymentById,
    listPayments,
    rejectPayment,
    verifyPayment
} from "../services/payment.service.js";

export const createPayment = async (req, res) => {
    try {
        const result = await createMembershipPayment({
            user: req.user,
            body: req.body,
            idempotencyHeader: req.headers["idempotency-key"]
        });

        return res.status(result.created ? 201 : 200).json({
            success: true,
            message: result.idempotentReplay
                ? "Existing payment request returned for this idempotency key."
                : "Payment request created successfully.",
            data: result.payment
        });
    } catch (error) {
        return sendError(res, error, "Create payment error");
    }
};

export const getPayments = async (req, res) => {
    try {
        const result = await listPayments({ user: req.user, query: req.query });

        return res.status(200).json({
            success: true,
            message: "Payments retrieved successfully.",
            data: result.data,
            pagination: result.pagination
        });
    } catch (error) {
        return sendError(res, error, "List payments error");
    }
};

export const getPayment = async (req, res) => {
    try {
        const payment = await getPaymentById({
            user: req.user,
            paymentId: req.params.paymentId
        });

        return res.status(200).json({
            success: true,
            message: "Payment retrieved successfully.",
            data: payment
        });
    } catch (error) {
        return sendError(res, error, "Get payment error");
    }
};

export const getMemberPayments = async (req, res) => {
    try {
        const result = await getMemberPaymentHistory({
            user: req.user,
            memberId: req.params.memberId
        });

        return res.status(200).json({
            success: true,
            message: "Member payment history retrieved successfully.",
            data: result
        });
    } catch (error) {
        return sendError(res, error, "Get member payments error");
    }
};

export const cancelPendingPayment = async (req, res) => {
    try {
        const payment = await cancelPayment({
            user: req.user,
            paymentId: req.params.paymentId,
            body: req.body ?? {}
        });

        return res.status(200).json({
            success: true,
            message: "Payment cancelled successfully.",
            data: payment
        });
    } catch (error) {
        return sendError(res, error, "Cancel payment error");
    }
};

export const verifyPendingPayment = async (req, res) => {
    try {
        const result = await verifyPayment({
            user: req.user,
            paymentId: req.params.paymentId,
            body: req.body ?? {}
        });

        return res.status(200).json({
            success: true,
            message: "Payment verified and membership activated.",
            data: result
        });
    } catch (error) {
        return sendError(res, error, "Verify payment error");
    }
};

export const rejectPendingPaymentClaim = async (req, res) => {
    try {
        const payment = await rejectPayment({
            user: req.user,
            paymentId: req.params.paymentId,
            body: req.body ?? {}
        });

        return res.status(200).json({
            success: true,
            message: "Payment claim rejected and audited.",
            data: payment
        });
    } catch (error) {
        return sendError(res, error, "Reject payment error");
    }
};
