import { getTodayIndiaUtcDate } from "../utils/payment.helpers.js";
import { prisma } from "../config/prisma.js";

export const getDashboardOverview = async (req, res) => {
    try {
        const gymId = req.user.gymId;
        const now = new Date();
        const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
        const startOfPrevMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);
        const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        const today = getTodayIndiaUtcDate(now);
        const in7Days = new Date(today.getTime() + 7 * 24 * 60 * 60 * 1000);
        const sixMonthsAgo = new Date(now.getFullYear(), now.getMonth() - 5, 1);

        const [
            totalMembers,
            prevMonthMembers,
            activeMemberships,
            expiringSoonCount, pendingPaymentsCount,
            expiringSoonList,
            pendingPaymentsList,
            currentMonthRevenueAgg,
            prevMonthRevenueAgg,
            todayCheckIns,
            recentMembers,
            recentPayments,
            recentAttendance,
            membersLast6Months,
            paymentsLast6Months
        ] = await Promise.all([
            prisma.member.count({ where: { gymId, status: { not: "ARCHIVED" } } }),
            prisma.member.count({
                where: { gymId, status: { not: "ARCHIVED" }, createdAt: { lt: startOfMonth } }
            }),
            prisma.membership.count({
                where: { gymId, status: "ACTIVE", startDate: { lte: today }, endDate: { gte: today } }
            }),
            prisma.membership.count({ where: { gymId, status: "ACTIVE", startDate: { lte: today }, endDate: { gte: today, lte: in7Days } } }),
            prisma.payment.count({ where: { gymId, status: "PENDING" } }),
            prisma.membership.findMany({
                where: { gymId, status: "ACTIVE", startDate: { lte: today }, endDate: { gte: today, lte: in7Days } },
                include: {
                    member: { select: { id: true, name: true, phone: true } },
                    plan: { select: { name: true } }
                },
                orderBy: { endDate: "asc" },
                take: 10
            }),
            prisma.payment.findMany({
                where: { gymId, status: "PENDING" },
                include: {
                    membership: {
                        include: {
                            member: { select: { id: true, name: true, phone: true } },
                            plan: { select: { name: true } }
                        }
                    }
                },
                orderBy: { createdAt: "desc" },
                take: 10
            }),
            prisma.payment.aggregate({
                where: { gymId, status: "PAID", paidAt: { gte: startOfMonth } },
                _sum: { amount: true }
            }),
            prisma.payment.aggregate({
                where: {
                    gymId,
                    status: "PAID",
                    paidAt: { gte: startOfPrevMonth, lt: startOfMonth }
                },
                _sum: { amount: true }
            }),
            prisma.attendance.count({
                where: { gymId, checkIn: { gte: startOfToday } }
            }),
            prisma.member.findMany({
                where: { gymId },
                orderBy: { createdAt: "desc" },
                take: 5,
                select: { id: true, name: true, createdAt: true }
            }),
            prisma.payment.findMany({
                where: { gymId, status: "PAID" },
                orderBy: { paidAt: "desc" },
                take: 5,
                include: {
                    membership: {
                        include: { member: { select: { name: true } } }
                    }
                }
            }),
            prisma.attendance.findMany({
                where: { gymId },
                orderBy: { checkIn: "desc" },
                take: 5,
                include: { member: { select: { name: true } } }
            }),
            prisma.member.findMany({
                where: { gymId, createdAt: { gte: sixMonthsAgo } },
                select: { createdAt: true }
            }),
            prisma.payment.findMany({
                where: { gymId, status: "PAID", paidAt: { gte: sixMonthsAgo } },
                select: { amount: true, paidAt: true }
            })
        ]);

        const monthlyRevenue = Number(currentMonthRevenueAgg._sum.amount || 0);
        const prevMonthlyRevenue = Number(prevMonthRevenueAgg._sum.amount || 0);

        const revenueChangePct = prevMonthlyRevenue > 0
            ? Math.round(((monthlyRevenue - prevMonthlyRevenue) / prevMonthlyRevenue) * 100)
            : null;
        const memberChangePct = prevMonthMembers > 0
            ? Math.round(((totalMembers - prevMonthMembers) / prevMonthMembers) * 100)
            : null;

        // Build 6-month series
        const months = [];
        for (let i = 5; i >= 0; i -= 1) {
            const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
            const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
            const label = d.toLocaleString("en-US", { month: "short" });
            months.push({ key, label, members: 0, revenue: 0 });
        }
        const monthMap = new Map(months.map((m) => [m.key, m]));

        for (const m of membersLast6Months) {
            const key = `${m.createdAt.getFullYear()}-${String(m.createdAt.getMonth() + 1).padStart(2, "0")}`;
            if (monthMap.has(key)) monthMap.get(key).members += 1;
        }
        for (const p of paymentsLast6Months) {
            if (!p.paidAt) continue;
            const key = `${p.paidAt.getFullYear()}-${String(p.paidAt.getMonth() + 1).padStart(2, "0")}`;
            if (monthMap.has(key)) monthMap.get(key).revenue += Number(p.amount || 0);
        }

        // Merge recent activity from real domain events
        const recentActivity = [
            ...recentMembers.map((m) => ({
                id: `member-${m.id}`,
                type: "MEMBER_REGISTERED",
                title: `${m.name} joined the gym`,
                timestamp: m.createdAt
            })),
            ...recentPayments.map((p) => ({
                id: `payment-${p.id}`,
                type: "PAYMENT_VERIFIED",
                title: `Payment of ₹${Number(p.amount)} verified for ${p.membership?.member?.name || "Member"}`,
                timestamp: p.paidAt || p.createdAt
            })),
            ...recentAttendance.map((a) => ({
                id: `attendance-${a.id}`,
                type: "ATTENDANCE_CHECKIN",
                title: `${a.member?.name || "Member"} checked in (${a.method})`,
                timestamp: a.checkIn
            }))
        ]
            .sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp))
            .slice(0, 10);

        return res.json({
            success: true,
            data: {
                kpis: {
                    totalMembers,
                    memberChangePct,
                    monthlyRevenue,
                    revenueChangePct,
                    activeMemberships,
                    expiringSoonCount,
                    pendingPaymentsCount
                },
                analytics: {
                    memberGrowth: months.map(({ label, members }) => ({ month: label, members })),
                    revenueTrend: months.map(({ label, revenue }) => ({ month: label, revenue })),
                    attendanceToday: {
                        checkedIn: todayCheckIns,
                        activeMembers: activeMemberships,
                        rate: activeMemberships > 0
                            ? Math.min(100, Math.round((todayCheckIns / activeMemberships) * 100))
                            : 0
                    }
                },
                expiringMemberships: expiringSoonList,
                pendingPayments: pendingPaymentsList,
                recentActivity
            }
        });
    } catch (error) {
        console.error("getDashboardOverview error:", error?.code || error?.name);
        return res.status(500).json({ success: false, message: "Failed to load dashboard overview." });
    }
};

export const globalSearch = async (req, res) => {
    try {
        const gymId = req.user.gymId;
        const q = String(req.query.q || "").trim();
        if (q.length < 2) {
            return res.json({ success: true, data: { members: [], payments: [], receipts: [] } });
        }

        const [members, payments, receipts] = await Promise.all([
            prisma.member.findMany({
                where: {
                    gymId,
                    OR: [
                        { name: { contains: q, mode: "insensitive" } },
                        { phone: { contains: q } },
                        { email: { contains: q, mode: "insensitive" } }
                    ]
                },
                take: 8,
                select: { id: true, name: true, phone: true, email: true, status: true }
            }),
            prisma.payment.findMany({
                where: {
                    gymId,
                    OR: [
                        { transactionId: { contains: q, mode: "insensitive" } },
                        { membership: { member: { name: { contains: q, mode: "insensitive" } } } }
                    ]
                },
                take: 6,
                include: {
                    membership: { include: { member: { select: { name: true } } } }
                }
            }),
            prisma.receipt.findMany({
                where: {
                    gymId,
                    receiptNumber: { contains: q, mode: "insensitive" }
                },
                take: 6,
                select: { id: true, receiptNumber: true, paymentId: true, issuedAt: true }
            })
        ]);

        return res.json({
            success: true,
            data: { members, payments, receipts }
        });
    } catch (error) {
        console.error("globalSearch error:", error?.code || error?.name);
        return res.status(500).json({ success: false, message: "Search failed." });
    }
};

export const getReportSummary = async (req, res) => {
    try {
        const gymId = req.user.gymId;
        const from = req.query.from ? new Date(req.query.from) : new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
        const to = req.query.to ? new Date(req.query.to) : new Date();

        const [payments, memberships, attendanceCount, newMembersCount] = await Promise.all([
            prisma.payment.findMany({
                where: { gymId, createdAt: { gte: from, lte: to } },
                include: {
                    membership: {
                        include: {
                            member: { select: { name: true, phone: true } },
                            plan: { select: { name: true } }
                        }
                    }
                },
                orderBy: { createdAt: "desc" }
            }),
            prisma.membership.findMany({
                where: { gymId, createdAt: { gte: from, lte: to } },
                include: {
                    member: { select: { name: true } },
                    plan: { select: { name: true, price: true } }
                }
            }),
            prisma.attendance.count({
                where: { gymId, checkIn: { gte: from, lte: to } }
            }),
            prisma.member.count({
                where: { gymId, createdAt: { gte: from, lte: to } }
            })
        ]);

        const verifiedRevenue = payments
            .filter((p) => p.status === "PAID")
            .reduce((sum, p) => sum + Number(p.amount || 0), 0);

        return res.json({
            success: true,
            data: {
                range: { from: from.toISOString(), to: to.toISOString() },
                summary: {
                    verifiedRevenue,
                    totalPayments: payments.length,
                    paidPayments: payments.filter((p) => p.status === "PAID").length,
                    pendingPayments: payments.filter((p) => p.status === "PENDING").length,
                    newMembers: newMembersCount,
                    newMemberships: memberships.length,
                    attendanceCheckIns: attendanceCount
                },
                payments
            }
        });
    } catch (error) {
        console.error("getReportSummary error:", error?.code || error?.name);
        return res.status(500).json({ success: false, message: "Failed to generate report." });
    }
};

export const exportPaymentsCsv = async (req, res) => {
    try {
        const gymId = req.user.gymId;
        const payments = await prisma.payment.findMany({
            where: { gymId },
            include: {
                membership: {
                    include: {
                        member: { select: { name: true, phone: true } },
                        plan: { select: { name: true } }
                    }
                }
            },
            orderBy: { createdAt: "desc" },
            take: 1000
        });

        const escapeCsv = (val) => `"${String(val ?? "").replace(/^([=+@\-\t\r])/, "'$1").replace(/"/g, '""')}"`;
        const header = ["Payment ID", "Member", "Phone", "Plan", "Amount", "Currency", "Status", "Method", "Reference", "Date"].join(",");
        const rows = payments.map((p) =>
            [
                p.id,
                p.membership?.member?.name || "",
                p.membership?.member?.phone || "",
                p.membership?.plan?.name || "",
                Number(p.amount).toFixed(2),
                p.currency,
                p.status,
                p.paymentMethod || "",
                p.transactionId || p.providerPaymentId || "",
                (p.paidAt || p.createdAt).toISOString()
            ]
                .map(escapeCsv)
                .join(",")
        );

        res.setHeader("Content-Type", "text/csv; charset=utf-8");
        res.setHeader("Content-Disposition", `attachment; filename="gymflow-payments-${new Date().toISOString().slice(0, 10)}.csv"`);
        return res.send([header, ...rows].join("\n"));
    } catch (error) {
        console.error("exportPaymentsCsv error:", error?.code || error?.name);
        return res.status(500).json({ success: false, message: "Failed to export CSV." });
    }
};
