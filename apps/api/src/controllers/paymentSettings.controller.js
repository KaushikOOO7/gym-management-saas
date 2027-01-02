import { z } from "zod";
import { prisma } from "../config/prisma.js";
import { HttpError, sendError } from "../utils/http-error.js";
import {
    isValidQrImageUrl,
    isValidUpiId,
    normalizeUpiId
} from "../utils/payment.helpers.js";

const nullableTrimmedString = (maxLength) => z
    .union([
        z.string().trim().max(maxLength),
        z.null()
    ])
    .transform(value => value === "" ? null : value);

const paymentSettingsSchema = z.object({
    businessName: nullableTrimmedString(120).optional(),
    upiId: z.union([z.string().trim().max(100), z.null()]).optional(),
    qrImageUrl: z.union([z.string().trim().max(2048), z.null()]).optional(),
    provider: z.union([
        z.enum(["RAZORPAY"]),
        z.null()
    ]).optional(),
    cashEnabled: z.boolean().optional(),
    upiEnabled: z.boolean().optional(),
    onlineEnabled: z.boolean().optional()
}).strict();

function toPublicSettings(settings) {
    if (!settings) {
        return {
            gymId: null,
            businessName: null,
            upiId: null,
            qrImageUrl: null,
            provider: null,
            providerAccountId: null,
            providerVerified: false,
            cashEnabled: true,
            upiEnabled: false,
            onlineEnabled: false,
            configured: false
        };
    }

    return {
        id: settings.id,
        gymId: settings.gymId,
        businessName: settings.businessName,
        upiId: settings.upiId,
        qrImageUrl: settings.qrImageUrl,
        provider: settings.provider,
        providerAccountId: settings.providerAccountId,
        providerVerified: settings.providerVerified,
        providerVerifiedAt: settings.providerVerifiedAt,
        cashEnabled: settings.cashEnabled,
        upiEnabled: settings.upiEnabled,
        onlineEnabled: settings.onlineEnabled,
        createdAt: settings.createdAt,
        updatedAt: settings.updatedAt,
        configured: true
    };
}

function validateEnablement(settings) {
    const hasUpi = Boolean(settings.upiId && isValidUpiId(settings.upiId));
    const hasQr = Boolean(settings.qrImageUrl && isValidQrImageUrl(settings.qrImageUrl));

    if (settings.upiEnabled && !hasUpi && !hasQr) {
        throw new HttpError(
            400,
            "UPI cannot be enabled without a valid UPI ID or configured QR image.",
            "UPI_CONFIGURATION_REQUIRED"
        );
    }

    if (settings.onlineEnabled) {
        const gatewayReady = settings.provider === "RAZORPAY"
            && settings.providerVerified === true
            && Boolean(settings.providerAccountId)
            && Boolean(settings.providerCredentialRef);

        if (!gatewayReady) {
            throw new HttpError(
                400,
                "Online payments require a verified, server-configured Razorpay account for this gym.",
                "GATEWAY_NOT_CONFIGURED"
            );
        }
    }
}

export const getPaymentSettings = async (req, res) => {
    try {
        const settings = await prisma.paymentSettings.findUnique({
            where: { gymId: req.user.gymId }
        });

        return res.status(200).json({
            success: true,
            message: "Payment settings retrieved successfully.",
            data: toPublicSettings(settings)
        });
    } catch (error) {
        return sendError(res, error, "Get payment settings error");
    }
};

export const updatePaymentSettings = async (req, res) => {
    try {
        const gymId = req.user.gymId;
        const parsed = paymentSettingsSchema.safeParse(req.body ?? {});

        if (!parsed.success) {
            throw new HttpError(
                400,
                "Invalid payment settings payload.",
                "VALIDATION_ERROR",
                parsed.error.issues.map(issue => ({
                    field: issue.path.join("."),
                    message: issue.message
                }))
            );
        }

        const input = parsed.data;

        if (Object.keys(input).length === 0) {
            throw new HttpError(
                400,
                "At least one payment setting must be provided.",
                "EMPTY_UPDATE"
            );
        }

        if (input.upiId !== undefined && input.upiId !== null) {
            if (!isValidUpiId(input.upiId)) {
                throw new HttpError(
                    400,
                    "Invalid UPI ID format.",
                    "INVALID_UPI_ID"
                );
            }

            input.upiId = normalizeUpiId(input.upiId);
        }

        if (input.qrImageUrl !== undefined && input.qrImageUrl !== null) {
            if (!isValidQrImageUrl(input.qrImageUrl)) {
                throw new HttpError(
                    400,
                    "QR image URL must be a safe HTTPS URL or an approved local upload path.",
                    "INVALID_QR_URL"
                );
            }
        }

        const existing = await prisma.paymentSettings.findUnique({
            where: { gymId }
        });

        const current = existing ?? {
            gymId,
            businessName: null,
            upiId: null,
            qrImageUrl: null,
            provider: null,
            providerAccountId: null,
            providerCredentialRef: null,
            providerVerified: false,
            cashEnabled: true,
            upiEnabled: false,
            onlineEnabled: false
        };

        const next = {
            ...current,
            ...input
        };

        if (input.provider !== undefined && input.provider !== current.provider) {
            next.providerVerified = false;
            next.providerVerifiedAt = null;
            next.providerAccountId = null;
            next.providerCredentialRef = null;
            next.onlineEnabled = false;
        }

        validateEnablement(next);

        const data = {
            businessName: next.businessName,
            upiId: next.upiId,
            qrImageUrl: next.qrImageUrl,
            provider: next.provider,
            cashEnabled: next.cashEnabled,
            upiEnabled: next.upiEnabled,
            onlineEnabled: next.onlineEnabled
        };

        const settings = await prisma.paymentSettings.upsert({
            where: { gymId },
            create: {
                gymId,
                ...data
            },
            update: data
        });

        return res.status(200).json({
            success: true,
            message: "Payment settings saved successfully.",
            data: toPublicSettings(settings)
        });
    } catch (error) {
        return sendError(res, error, "Update payment settings error");
    }
};
