const buckets = new Map();
const MAX_BUCKETS = 10_000;

/**
 * Lightweight in-memory fixed-window rate limiter.
 * Disabled automatically in NODE_ENV=test unless explicitly enabled.
 */
export function createRateLimiter({ windowMs = 60_000, max = 60, keyPrefix = "api" } = {}) {
    return (req, res, next) => {
        if (process.env.NODE_ENV === "test" && process.env.TEST_RATE_LIMIT !== "true") {
            return next();
        }

        const ip = req.ip || req.socket?.remoteAddress || "unknown";
        const key = `${keyPrefix}:${ip}`;
        const now = Date.now();
        const entry = buckets.get(key);

        if (!entry || now - entry.windowStart >= windowMs) {
            if (!entry) {
                if (buckets.size >= MAX_BUCKETS) {
                    const oldestKey = buckets.keys().next().value;
                    if (oldestKey !== undefined) buckets.delete(oldestKey);
                }
                setTimeout(() => buckets.delete(key), windowMs).unref();
            }
            buckets.set(key, { windowStart: now, count: 1 });
            return next();
        }

        entry.count += 1;
        if (entry.count > max) {
            const retryAfterSec = Math.ceil((entry.windowStart + windowMs - now) / 1000);
            res.setHeader("Retry-After", String(Math.max(1, retryAfterSec)));
            return res.status(429).json({
                success: false,
                message: "Too many requests. Please try again shortly.",
                code: "RATE_LIMIT_EXCEEDED"
            });
        }

        return next();
    };
}
