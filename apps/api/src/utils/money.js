const MONEY_PATTERN = /^(-?)(\d+)(?:\.(\d{1,2}))?$/;

export function decimalToPaise(value) {
    const text = typeof value === "object" && value !== null && typeof value.toFixed === "function"
        ? value.toFixed(2)
        : String(value ?? "").trim();

    const match = MONEY_PATTERN.exec(text);

    if (!match) {
        throw new Error("Invalid decimal money value.");
    }

    const sign = match[1] === "-" ? -1 : 1;
    const whole = Number(match[2]);
    const fraction = Number((match[3] || "").padEnd(2, "0"));
    const paise = sign * (whole * 100 + fraction);

    if (!Number.isSafeInteger(paise)) {
        throw new Error("Money value is outside the safe integer range.");
    }

    return paise;
}

export function paiseToDecimalString(paise) {
    if (!Number.isSafeInteger(paise)) {
        throw new Error("Paise amount must be a safe integer.");
    }

    const sign = paise < 0 ? "-" : "";
    const absolute = Math.abs(paise);
    const whole = Math.floor(absolute / 100);
    const fraction = String(absolute % 100).padStart(2, "0");

    return `${sign}${whole}.${fraction}`;
}

export function formatInr(paise) {
    const amount = paiseToDecimalString(paise);
    const [whole, fraction] = amount.split(".");
    const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");

    return `INR ${grouped}.${fraction}`;
}
