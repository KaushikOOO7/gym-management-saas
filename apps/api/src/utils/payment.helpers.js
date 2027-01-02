import crypto from "node:crypto";
import { HttpError } from "./http-error.js";
import { paiseToDecimalString } from "./money.js";

export const PAYMENT_METHODS = Object.freeze({
    CASH: "CASH",
    UPI: "UPI",
    RAZORPAY: "RAZORPAY"
});

export const PAYMENT_METHOD_VALUES = Object.values(PAYMENT_METHODS);

export const UPI_ID_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9._-]{1,63}@[a-zA-Z][a-zA-Z0-9.-]{1,63}$/;
export const UTR_PATTERN = /^[A-Z0-9]{8,40}$/;
export const IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9._:-]{8,128}$/;

export function normalizeUpiId(value) {
    return typeof value === "string" ? value.trim().toLowerCase() : "";
}

export function isValidUpiId(value) {
    const normalized = normalizeUpiId(value);
    return normalized.length <= 100 && UPI_ID_PATTERN.test(normalized);
}

export function normalizeTransactionReference(value) {
    if (typeof value !== "string") {
        return "";
    }

    return value.trim().toUpperCase().replace(/[\s-]+/g, "");
}

export function isValidTransactionReference(value) {
    return UTR_PATTERN.test(normalizeTransactionReference(value));
}

export function normalizeIdempotencyKey(value) {
    if (value === undefined || value === null || value === "") {
        return null;
    }

    if (typeof value !== "string" || !IDEMPOTENCY_KEY_PATTERN.test(value.trim())) {
        throw new HttpError(
            400,
            "Idempotency key must be 8-128 characters using letters, numbers, dot, underscore, colon, or hyphen.",
            "INVALID_IDEMPOTENCY_KEY"
        );
    }

    return value.trim();
}

export function isSafeHttpsUrl(value) {
    if (typeof value !== "string") {
        return false;
    }

    const trimmed = value.trim();

    if (!trimmed || trimmed.length > 2048) {
        return false;
    }

    try {
        const parsed = new URL(trimmed);

        if (parsed.protocol !== "https:") {
            return false;
        }

        if (parsed.username || parsed.password) {
            return false;
        }

        return Boolean(parsed.hostname);
    } catch {
        return false;
    }
}

export function isValidQrImageUrl(value) {
    if (isSafeHttpsUrl(value)) {
        return true;
    }

    if (typeof value !== "string") {
        return false;
    }

    const trimmed = value.trim();

    return /^\/uploads\/[A-Za-z0-9/_-]+\.(png|jpg|jpeg|webp)$/i.test(trimmed)
        && !trimmed.includes("..");
}

export function buildUpiUri({
    upiId,
    businessName,
    amountPaise,
    transactionReference,
    note
}) {
    if (!isValidUpiId(upiId)) {
        throw new HttpError(400, "A valid UPI ID is required.", "INVALID_UPI_ID");
    }

    const params = [
        ["pa", normalizeUpiId(upiId)],
        ["pn", (businessName || "Gym").trim().slice(0, 100)],
        ["am", paiseToDecimalString(amountPaise)],
        ["cu", "INR"]
    ];

    if (transactionReference) {
        params.push(["tr", String(transactionReference).slice(0, 64)]);
    }

    if (note) {
        params.push(["tn", String(note).slice(0, 100)]);
    }

    const query = params
        .map(([key, value]) => `${key}=${encodeURIComponent(value)}`)
        .join("&");

    return `upi://pay?${query}`;
}

export function addMonthsUtc(date, months) {
    const year = date.getUTCFullYear();
    const month = date.getUTCMonth();
    const day = date.getUTCDate();
    const targetMonth = month + months;
    const targetYear = year + Math.floor(targetMonth / 12);
    const normalizedMonth = ((targetMonth % 12) + 12) % 12;
    const lastDay = new Date(Date.UTC(targetYear, normalizedMonth + 1, 0)).getUTCDate();

    return new Date(Date.UTC(
        targetYear,
        normalizedMonth,
        Math.min(day, lastDay)
    ));
}

export function getTodayIndiaUtcDate(now = new Date()) {
    const parts = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Kolkata",
        year: "numeric",
        month: "2-digit",
        day: "2-digit"
    }).formatToParts(now);

    const values = Object.fromEntries(
        parts
            .filter(part => part.type !== "literal")
            .map(part => [part.type, part.value])
    );

    return new Date(Date.UTC(
        Number(values.year),
        Number(values.month) - 1,
        Number(values.day)
    ));
}

export function parseDateOnly(value) {
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
        return null;
    }

    const [year, month, day] = value.split("-").map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));

    if (
        date.getUTCFullYear() !== year
        || date.getUTCMonth() !== month - 1
        || date.getUTCDate() !== day
    ) {
        return null;
    }

    return date;
}

export function addDaysUtc(date, days) {
    return new Date(date.getTime() + days * 24 * 60 * 60 * 1000);
}

export function getEffectiveRenewalStart(activeMembershipEndDate, requestedStartDate, today) {
    if (requestedStartDate) {
        return requestedStartDate;
    }

    if (activeMembershipEndDate && activeMembershipEndDate >= today) {
        return addDaysUtc(activeMembershipEndDate, 1);
    }

    return today;
}

export function buildReceiptNumber(gymId, paymentId) {
    const gymPart = String(gymId).replace(/[^A-Za-z0-9]/g, "").slice(0, 8).toUpperCase();
    const paymentPart = String(paymentId).replace(/[^A-Za-z0-9]/g, "").slice(0, 12).toUpperCase();

    return `RCPT-${gymPart}-${paymentPart}`;
}

export function hashPayload(buffer) {
    return crypto.createHash("sha256").update(buffer).digest("hex");
}

export function serializePayment(payment, extra = {}) {
    return {
        ...payment,
        amount: payment.amount?.toFixed ? payment.amount.toFixed(2) : String(payment.amount),
        ...extra
    };
}
