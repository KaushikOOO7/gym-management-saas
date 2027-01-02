import { prisma } from "../config/prisma.js";
import { recordAuditLog } from "../services/audit.service.js";
import { executeWorkflow } from "../services/automation.service.js";
import { sendError } from "../utils/http-error.js";

const DEFAULT_WORKFLOWS = [
    {
        workflowKey: "GOOGLE_SHEETS_MEMBER",
        name: "Member registration",
        description: "Sync new members to your gym’s Google Sheet via n8n.",
        defaultConfig: { channel: "GOOGLE_SHEETS" }
    },
    {
        workflowKey: "PAYMENT_STATUS_UPDATE",
        name: "Payment and renewal updates",
        description: "Sync payment status and membership dates to Google Sheets via n8n.",
        defaultConfig: { channel: "GOOGLE_SHEETS" }
    },
    {
        workflowKey: "NEW_MEMBER_WELCOME",
        name: "New Member Welcome",
        description: "Send WhatsApp welcome message when a new member registers.",
        defaultConfig: { channel: "WHATSAPP" }
    },
    {
        workflowKey: "MEMBERSHIP_EXPIRY_REMINDER",
        name: "Membership Expiry Reminders",
        description: "Notify members before their membership expires.",
        defaultConfig: { reminderDays: [7, 3, 1], channel: "WHATSAPP" }
    },
    {
        workflowKey: "PAYMENT_PENDING_REMINDER",
        name: "Payment Pending Reminders",
        description: "Follow up on pending membership payments.",
        defaultConfig: { minAgeHours: 24, channel: "WHATSAPP" }
    },
    {
        workflowKey: "PAYMENT_CONFIRMATION",
        name: "Payment Confirmation & Receipt",
        description: "Send payment confirmation and receipt number upon verification.",
        defaultConfig: { channel: "WHATSAPP" }
    },
    {
        workflowKey: "DAILY_OWNER_REPORT",
        name: "Daily Owner Summary",
        description: "Send daily gym revenue, attendance, and expiry summary to owner.",
        defaultConfig: { channel: "WHATSAPP", hour: 21 }
    }
];

export const getAutomations = async (req, res) => {
    try {
        const gymId = req.user.gymId;

        const [configs, executions, notificationStats] = await Promise.all([
            prisma.automationConfig.findMany({ where: { gymId } }),
            prisma.automationExecution.findMany({
                where: { gymId },
                orderBy: { executedAt: "desc" },
                take: 30
            }),
            prisma.notificationEvent.groupBy({
                by: ["status"],
                where: { gymId },
                _count: { id: true }
            })
        ]);

        const configMap = new Map(configs.map((c) => [c.workflowKey, c]));
        const workflows = DEFAULT_WORKFLOWS.map((wf) => {
            const saved = configMap.get(wf.workflowKey);
            const lastExecution = executions.find((e) => e.workflowKey === wf.workflowKey) || null;
            return {
                workflowKey: wf.workflowKey,
                name: wf.name,
                description: wf.description,
                enabled: saved ? saved.enabled : true,
                config: saved?.config || wf.defaultConfig,
                updatedAt: saved?.updatedAt || null,
                lastExecution
            };
        });

        const deliveryStats = { PENDING: 0, SENT: 0, FAILED: 0 };
        for (const row of notificationStats) {
            deliveryStats[row.status] = row._count.id;
        }

        return res.json({
            success: true,
            data: {
                workflows,
                executions,
                deliveryStats
            }
        });
    } catch (error) {
        console.error("getAutomations error:", error?.code || error?.name);
        return res.status(500).json({ success: false, message: "Failed to load automations." });
    }
};

export const updateAutomationConfig = async (req, res) => {
    try {
        const gymId = req.user.gymId;
        const { workflowKey } = req.params;
        const { enabled, config } = req.body;

        const validKeys = new Set(DEFAULT_WORKFLOWS.map((w) => w.workflowKey));
        if (!validKeys.has(workflowKey)) {
            return res.status(400).json({ success: false, message: "Invalid workflowKey." });
        }

        const updated = await prisma.automationConfig.upsert({
            where: { gymId_workflowKey: { gymId, workflowKey } },
            create: {
                gymId,
                workflowKey,
                enabled: typeof enabled === "boolean" ? enabled : true,
                config: config ?? undefined
            },
            update: {
                ...(typeof enabled === "boolean" ? { enabled } : {}),
                ...(config !== undefined ? { config } : {})
            }
        });

        await recordAuditLog({
            gymId,
            actorId: req.user.userId,
            actorRole: req.user.role,
            action: "AUTOMATION_CONFIG_UPDATED",
            entityType: "AutomationConfig",
            entityId: updated.id,
            metadata: { workflowKey, enabled: updated.enabled }
        });

        return res.json({
            success: true,
            message: "Automation configuration updated.",
            data: updated
        });
    } catch (error) {
        console.error("updateAutomationConfig error:", error?.code || error?.name);
        return res.status(500).json({ success: false, message: "Failed to update automation config." });
    }
};

export const runAutomationWorkflow = async (req, res) => {
    try {
        const execution = await executeWorkflow(req.user.gymId, req.params.workflowKey);
        return res.json({ success: true, data: { execution } });
    } catch (error) {
        return sendError(res, error, "Run automation");
    }
};
