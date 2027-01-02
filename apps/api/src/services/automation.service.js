import { prisma } from "../config/prisma.js";
import { HttpError } from "../utils/http-error.js";

const DAY = 86_400_000;
const scheduled = ["MEMBERSHIP_EXPIRY_REMINDER", "PAYMENT_PENDING_REMINDER", "DAILY_OWNER_REPORT"];

async function configFor(db, gymId, workflowKey) {
    return db.automationConfig.findUnique({ where: { gymId_workflowKey: { gymId, workflowKey } } });
}

export async function queueWorkflow(db, gymId, template, key, payload, recipient = null) {
    const channel = ["GOOGLE_SHEETS_MEMBER", "PAYMENT_STATUS_UPDATE"].includes(template)
        ? "GOOGLE_SHEETS" : "WHATSAPP";
    const eventKey = [gymId, template, key].join(":");
    const result = await db.notificationEvent.createMany({
        data: [{ gymId, eventKey, channel, template, recipient, payload }],
        skipDuplicates: true
    });
    return result.count;
}

async function queueDomainEvent(tx, gymId, workflowKey, key, payload, recipient) {
    if ((await configFor(tx, gymId, workflowKey))?.enabled === false) return;
    const queued = await queueWorkflow(tx, gymId, workflowKey, key, payload, recipient);
    if (queued) await tx.automationExecution.create({
        data: { gymId, workflowKey, status: "QUEUED", summary: { queued } }
    });
}

export async function memberRegistered(tx, member) {
    const { id, name, phone, email, gymId, createdAt } = member;
    await queueDomainEvent(tx, gymId, "GOOGLE_SHEETS_MEMBER", id, {
        memberId: id, name, phone, email, registeredAt: createdAt.toISOString()
    });
    await queueDomainEvent(tx, gymId, "NEW_MEMBER_WELCOME", id, {
        memberId: id, text: "Welcome to your gym, " + name + "! Your membership details are available in GymFlow."
    }, phone);
}

export async function paymentChanged(tx, paymentId) {
    const payment = await tx.payment.findUniqueOrThrow({
        where: { id: paymentId },
        include: { membership: true }
    });
    const { membership, status, gymId } = payment;
    if (membership.gymId !== gymId) throw new Error("Invalid membership association");
    await queueDomainEvent(tx, gymId, "PAYMENT_STATUS_UPDATE", paymentId + ":" + status, {
        paymentId, status, memberId: membership.memberId, membershipId: membership.id,
        amount: payment.amount.toFixed(2), currency: payment.currency,
        membershipStatus: membership.status, startDate: membership.startDate.toISOString(),
        endDate: membership.endDate.toISOString(), updatedAt: payment.updatedAt.toISOString()
    });
}

export async function runWorkflow(gymId, workflowKey, now = new Date(), automatic = false) {
    if (!scheduled.includes(workflowKey)) throw new HttpError(400, "Only scheduled workflows can be run manually.");
    const saved = await configFor(prisma, gymId, workflowKey);
    if (saved?.enabled === false) {
        if (automatic) return;
        throw new HttpError(409, "This workflow is paused.", "WORKFLOW_DISABLED");
    }
    const config = saved?.config || {};
    const gym = await prisma.gym.findUniqueOrThrow({ where: { id: gymId } });
    const local = new Intl.DateTimeFormat("en-CA", {
        timeZone: gym.timezone, year: "numeric", month: "2-digit", day: "2-digit", hourCycle: "h23", hour: "numeric"
    });
    const parts = Object.fromEntries(local.formatToParts(now).map(({ type, value }) => [type, value]));
    const date = [parts.year, parts.month, parts.day].join("-");
    const today = new Date(date);
    let queued = 0;
    let eligible = 0;
    if (workflowKey === "DAILY_OWNER_REPORT") {
        if (automatic && Number(parts.hour) < (config.hour ?? 21)) return;
        const eventKey = [gymId, workflowKey, date].join(":");
        if (!await prisma.notificationEvent.findUnique({ where: { eventKey } })) {
            if (!gym.phone) throw new HttpError(409, "Add the owner phone to the gym profile before scheduling reports.");
            const [bounds] = await prisma.$queryRaw`SELECT (${date}::date::timestamp AT TIME ZONE ${gym.timezone}) AS start`;
            const range = { gte: bounds.start, lte: now };
            const [visits, sales, members, expiring] = await Promise.all([
                prisma.attendance.count({ where: { gymId, checkIn: range } }),
                prisma.payment.aggregate({ where: { gymId, status: "PAID", paidAt: range }, _sum: { amount: true } }),
                prisma.member.count({ where: { gymId, createdAt: range } }),
                prisma.membership.count({ where: { gymId, status: "ACTIVE", endDate: today } })
            ]);
            const revenue = String(sales._sum.amount || 0);
            eligible = 1;
            queued = await queueWorkflow(prisma, gymId, workflowKey, date, {
                date, visits, members, expiring, revenue,
                text: `${gym.name} · ${date} · ${visits} visits, ${members} new members, ₹${revenue} paid, ${expiring} expiring today.`
            }, gym.phone);
        }
    } else if (workflowKey === "MEMBERSHIP_EXPIRY_REMINDER") {
        const days = config.reminderDays ?? [7, 3, 1];
        const matches = await prisma.membership.findMany({
            where: { gymId, status: "ACTIVE", member: { gymId, status: "ACTIVE" },
                startDate: { lte: today }, endDate: { in: days.map(day => new Date(+today + day * DAY)) } },
            include: { member: true }
        });
        eligible = matches.length;
        for (const m of matches) {
            const expiry = m.endDate.toISOString().slice(0, 10);
            queued += await queueWorkflow(prisma, gymId, workflowKey, [m.id, expiry, date].join(":"), {
                membershipId: m.id, expiry, text: `${m.member.name}, your membership at ${gym.name} expires on ${expiry}.`
            }, m.member.phone);
        }
    } else {
        const matches = await prisma.payment.findMany({
            where: { gymId, status: "PENDING", createdAt: { lte: new Date(+now - (config.minAgeHours ?? 24) * 3600000) },
                membership: { gymId, member: { gymId, status: "ACTIVE" } } },
            include: { membership: { include: { member: true } } }
        });
        eligible = matches.length;
        for (const p of matches) {
            queued += await queueWorkflow(prisma, gymId, workflowKey, p.id + ":" + date, {
                paymentId: p.id, text: `Your payment of ₹${p.amount} at ${gym.name} is pending verification.`
            }, p.membership.member.phone);
        }
    }
    if (automatic && !queued) return;
    return prisma.automationExecution.create({
        data: { gymId, workflowKey, status: queued ? "QUEUED" : "NO_NEW_EVENTS", summary: { eligible, queued, date } }
    });
}

export async function executeWorkflow(gymId, key, now, automatic) {
    try {
        return await runWorkflow(gymId, key, now, automatic);
    } catch (error) {
        if (scheduled.includes(key) && error.code !== "WORKFLOW_DISABLED") {
            await prisma.automationExecution.create({ data: {
                gymId, workflowKey: key, status: "FAILED",
                errorMessage: error instanceof HttpError ? error.message : "Could not queue workflow."
            } });
        }
        throw error;
    }
}

export async function runScheduledWorkflows(now = new Date()) {
    const gyms = await prisma.gym.findMany({ select: { id: true } });
    for (const gym of gyms) {
        for (const key of scheduled) {
            await executeWorkflow(gym.id, key, now, true).catch(error => console.error("Scheduled workflow", key, error.code || error.name));
        }
    }
}
