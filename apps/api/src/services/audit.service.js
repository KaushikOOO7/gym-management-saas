import { prisma } from "../config/prisma.js";

/**
 * Records an immutable audit log entry for a tenant-scoped action.
 * Never throws to avoid breaking primary business transactions; logs errors instead.
 */
export async function recordAuditLog({
    gymId,
    actorId = null,
    actorRole = null,
    action,
    entityType,
    entityId = null,
    metadata = null
}) {
    if (!gymId || !action || !entityType) return null;
    try {
        return await prisma.auditLog.create({
            data: {
                gymId,
                actorId,
                actorRole,
                action,
                entityType,
                entityId,
                metadata
            }
        });
    } catch (error) {
        console.error("Audit log write failed:", error?.code || error?.name);
        return null;
    }
}
