import { sendError } from "../utils/http-error.js";
import {
    generateReceiptPdf,
    getReceiptById,
    listReceipts
} from "../services/receipt.service.js";

export const getReceipts = async (req, res) => {
    try {
        const result = await listReceipts({ user: req.user, query: req.query });

        return res.status(200).json({
            success: true,
            message: "Receipts retrieved successfully.",
            data: result.data,
            pagination: result.pagination
        });
    } catch (error) {
        return sendError(res, error, "List receipts error");
    }
};

export const getReceipt = async (req, res) => {
    try {
        const receipt = await getReceiptById({
            user: req.user,
            receiptId: req.params.receiptId
        });

        return res.status(200).json({
            success: true,
            message: "Receipt retrieved successfully.",
            data: receipt
        });
    } catch (error) {
        return sendError(res, error, "Get receipt error");
    }
};

export const downloadReceiptPdf = async (req, res) => {
    try {
        const receipt = await getReceiptById({
            user: req.user,
            receiptId: req.params.receiptId
        });
        const pdf = await generateReceiptPdf({
            user: req.user,
            receiptId: req.params.receiptId
        });

        res.setHeader("Content-Type", "application/pdf");
        res.setHeader(
            "Content-Disposition",
            `attachment; filename="${receipt.receiptNumber}.pdf"`
        );
        res.setHeader("Content-Length", pdf.length);

        return res.status(200).send(pdf);
    } catch (error) {
        return sendError(res, error, "Receipt PDF error");
    }
};
