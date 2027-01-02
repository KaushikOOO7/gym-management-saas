export class HttpError extends Error {
    constructor(statusCode, message, code = "REQUEST_FAILED", details = undefined) {
        super(message);
        this.name = "HttpError";
        this.statusCode = statusCode;
        this.code = code;
        this.details = details;
    }
}

export function sendError(res, error, context = "Request error") {
    if (error instanceof HttpError) {
        const body = {
            success: false,
            message: error.message,
            code: error.code
        };

        if (error.details !== undefined) {
            body.details = error.details;
        }

        return res.status(error.statusCode).json(body);
    }

    if (error?.code === "P2002") {
        return res.status(409).json({
            success: false,
            message: "A conflicting record already exists.",
            code: "CONFLICT"
        });
    }

    if (error?.code === "P2025") {
        return res.status(404).json({
            success: false,
            message: "The requested record was not found.",
            code: "NOT_FOUND"
        });
    }

    if (
        error?.code === "P2034"
        || error?.code === "40001"
        || error?.meta?.code === "40001"
        || String(error?.message || "").includes("could not serialize access")
    ) {
        return res.status(409).json({
            success: false,
            message: "The record was modified concurrently. Please retry.",
            code: "CONCURRENT_MODIFICATION"
        });
    }

    console.error(`${context}:`, error?.code || error?.name);

    return res.status(500).json({
        success: false,
        message: "Internal server error.",
        code: "INTERNAL_ERROR"
    });
}
