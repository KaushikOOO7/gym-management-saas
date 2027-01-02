import { prisma } from "../config/prisma.js";
import { HttpError } from "../utils/http-error.js";

const KEY_ID_PATTERN = /^rzp_(test|live)_[A-Za-z0-9]+$/;

export function parseRazorpayAccountsConfig() {
    const raw = process.env.RAZORPAY_ACCOUNTS_JSON;

    if (!raw) {
        throw new HttpError(
            503,
            "Razorpay server credentials are not configured.",
            "GATEWAY_CREDENTIALS_UNAVAILABLE"
        );
    }

    let accounts;

    try {
        accounts = JSON.parse(raw);
    } catch {
        throw new HttpError(
            503,
            "Razorpay server credential configuration is invalid.",
            "GATEWAY_CREDENTIALS_INVALID"
        );
    }

    if (!accounts || typeof accounts !== "object" || Array.isArray(accounts)) {
        throw new HttpError(
            503,
            "Razorpay server credential configuration is invalid.",
            "GATEWAY_CREDENTIALS_INVALID"
        );
    }

    return accounts;
}

export function validateRazorpayCredentialEntry(entry) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
        throw new HttpError(
            503,
            "Razorpay credentials for this gym are unavailable.",
            "GATEWAY_CREDENTIALS_UNAVAILABLE"
        );
    }

    const { keyId, keySecret, accountId } = entry;

    if (
        typeof keyId !== "string"
        || !KEY_ID_PATTERN.test(keyId)
        || typeof keySecret !== "string"
        || keySecret.length < 8
        || typeof accountId !== "string"
        || accountId.trim().length < 3
    ) {
        throw new HttpError(
            503,
            "Razorpay credential configuration is invalid.",
            "GATEWAY_CREDENTIALS_INVALID"
        );
    }

    const expectedMode = (process.env.RAZORPAY_KEY_MODE || "").trim().toLowerCase();

    if (expectedMode && !keyId.startsWith(`rzp_${expectedMode}_`)) {
        throw new HttpError(
            503,
            "Razorpay key mode does not match the configured environment.",
            "GATEWAY_MODE_MISMATCH"
        );
    }

    return {
        keyId,
        keySecret,
        accountId: accountId.trim()
    };
}

export async function bindGymRazorpayAccount({ gymId, credentialRef, enableOnline = true }) {
    if (!gymId || typeof gymId !== "string") {
        throw new HttpError(400, "gymId is required.", "INVALID_GYM_ID");
    }

    if (!credentialRef || typeof credentialRef !== "string") {
        throw new HttpError(400, "credentialRef is required.", "INVALID_CREDENTIAL_REF");
    }

    const gym = await prisma.gym.findUnique({
        where: { id: gymId },
        select: { id: true }
    });

    if (!gym) {
        throw new HttpError(404, "Gym not found.", "GYM_NOT_FOUND");
    }

    const accounts = parseRazorpayAccountsConfig();
    const credential = validateRazorpayCredentialEntry(accounts[credentialRef]);

    const conflictingAccount = await prisma.paymentSettings.findFirst({
        where: {
            gymId: { not: gymId },
            OR: [
                { providerCredentialRef: credentialRef },
                {
                    provider: "RAZORPAY",
                    providerAccountId: credential.accountId
                }
            ]
        },
        select: { gymId: true }
    });

    if (conflictingAccount) {
        throw new HttpError(
            409,
            "This Razorpay credential is already bound to another gym. Each gym must use its own payment account.",
            "GATEWAY_ACCOUNT_ALREADY_BOUND"
        );
    }

    const settings = await prisma.paymentSettings.upsert({
        where: { gymId },
        create: {
            gymId,
            provider: "RAZORPAY",
            providerAccountId: credential.accountId,
            providerCredentialRef: credentialRef,
            providerVerified: true,
            providerVerifiedAt: new Date(),
            onlineEnabled: enableOnline
        },
        update: {
            provider: "RAZORPAY",
            providerAccountId: credential.accountId,
            providerCredentialRef: credentialRef,
            providerVerified: true,
            providerVerifiedAt: new Date(),
            onlineEnabled: enableOnline
        },
        select: {
            gymId: true,
            provider: true,
            providerAccountId: true,
            providerVerified: true,
            providerVerifiedAt: true,
            onlineEnabled: true
        }
    });

    return settings;
}
