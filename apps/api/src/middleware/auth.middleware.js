import jwt from "jsonwebtoken";

// ============================================
// AUTHENTICATION MIDDLEWARE
// ============================================

export const authenticate = (req, res, next) => {
    try {
        // 1. Check Authorization header
        const authHeader = req.headers.authorization;

        if (!authHeader || !authHeader.startsWith("Bearer ")) {
            return res.status(401).json({
                success: false,
                message: "Authentication required. Please log in."
            });
        }

        // 2. Extract JWT token
        const token = authHeader.split(" ")[1];

        if (!token) {
            return res.status(401).json({
                success: false,
                message: "Authentication token is missing."
            });
        }

        // 3. Check JWT secret
        if (!process.env.JWT_SECRET) {
            console.error("JWT_SECRET is not configured.");

            return res.status(500).json({
                success: false,
                message: "Authentication service is not configured."
            });
        }

        // 4. Verify JWT token
        const decoded = jwt.verify(
            token,
            process.env.JWT_SECRET
        );

        // 5. Validate token payload
        if (
            !decoded ||
            typeof decoded !== "object" ||
            !decoded.sub ||
            !decoded.role
        ) {
            return res.status(401).json({
                success: false,
                message: "Invalid authentication token."
            });
        }

        // 6. Attach authenticated user to request
        req.user = {
            userId: decoded.sub,
            gymId: decoded.gymId || null,
            role: decoded.role
        };

        // 7. Continue to controller
        next();

    } catch (error) {

        if (error.name === "TokenExpiredError") {
            return res.status(401).json({
                success: false,
                message: "Session expired. Please log in again."
            });
        }

        if (error.name === "JsonWebTokenError") {
            return res.status(401).json({
                success: false,
                message: "Invalid authentication token."
            });
        }

        console.error("Authentication error:", error);

        return res.status(500).json({
            success: false,
            message: "Authentication failed."
        });
    }
};


// ============================================
// ROLE AUTHORIZATION MIDDLEWARE
// ============================================

export const authorize = (...allowedRoles) => {

    return (req, res, next) => {

        // Check authenticated user
        if (!req.user) {
            return res.status(401).json({
                success: false,
                message: "Please authenticate first."
            });
        }

        // Check user role
        if (!allowedRoles.includes(req.user.role)) {
            return res.status(403).json({
                success: false,
                message: "You do not have permission to access this resource."
            });
        }

        next();
    };
};


// ============================================
// GYM ACCESS MIDDLEWARE
// ============================================

export const requireGymAccess = (req, res, next) => {

    if (!req.user || !req.user.gymId) {
        return res.status(403).json({
            success: false,
            message: "Gym access is required."
        });
    }

    next();
};