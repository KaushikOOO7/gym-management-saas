import { paymentChanged } from "../services/automation.service.js";
import { prisma } from "../config/prisma.js";

// ==========================================
// CREATE MEMBERSHIP PLAN
// ==========================================

export const createPlan = async (req, res) => {
    try {
        const gymId = req.user.gymId;

        const { name, duration, price, description } = req.body;

        if (!name || !duration || price === undefined) {
            return res.status(400).json({
                success: false,
                message: "Name, duration and price are required."
            });
        }

        const planDuration = Number(duration);
        const planPrice = Number(price);

        if (
            !Number.isInteger(planDuration) ||
            planDuration < 1 ||
            planDuration > 120
        ) {
            return res.status(400).json({
                success: false,
                message: "Duration must be between 1 and 120 months."
            });
        }

        if (
            !Number.isFinite(planPrice) ||
            planPrice <= 0 ||
            planPrice > 10000000
        ) {
            return res.status(400).json({
                success: false,
                message: "Enter a valid membership price."
            });
        }

        const plan = await prisma.membershipPlan.create({
            data: {
                gymId,
                name: name.trim(),
                duration: planDuration,
                price: planPrice,
                description: description?.trim() || null
            }
        });

        return res.status(201).json({
            success: true,
            message: "Membership plan created successfully!",
            data: plan
        });

    } catch (error) {
        console.error("Create plan error:", error?.code || error?.name);

        return res.status(500).json({
            success: false,
            message: "Unable to create membership plan."
        });
    }
};


// ==========================================
// GET ALL MEMBERSHIP PLANS
// ==========================================

export const getPlans = async (req, res) => {
    try {
        const plans = await prisma.membershipPlan.findMany({
            where: {
                gymId: req.user.gymId
            },
            orderBy: {
                createdAt: "desc"
            }
        });

        return res.status(200).json({
            success: true,
            count: plans.length,
            data: plans
        });

    } catch (error) {
        console.error("Get plans error:", error?.code || error?.name);

        return res.status(500).json({
            success: false,
            message: "Unable to fetch membership plans."
        });
    }
};


// ==========================================
// GET SINGLE MEMBERSHIP PLAN
// ==========================================

export const getPlanById = async (req, res) => {
    try {
        const plan = await prisma.membershipPlan.findFirst({
            where: {
                id: req.params.id,
                gymId: req.user.gymId
            }
        });

        if (!plan) {
            return res.status(404).json({
                success: false,
                message: "Membership plan not found."
            });
        }

        return res.status(200).json({
            success: true,
            data: plan
        });

    } catch (error) {
        console.error("Get plan error:", error?.code || error?.name);

        return res.status(500).json({
            success: false,
            message: "Unable to fetch membership plan."
        });
    }
};


// ==========================================
// UPDATE MEMBERSHIP PLAN
// ==========================================

export const updatePlan = async (req, res) => {
    try {
        const gymId = req.user.gymId;
        const { name, duration, price, description } = req.body;

        const existingPlan = await prisma.membershipPlan.findFirst({
            where: {
                id: req.params.id,
                gymId
            }
        });

        if (!existingPlan) {
            return res.status(404).json({
                success: false,
                message: "Membership plan not found."
            });
        }

        const data = {};

        if (name !== undefined) {
            if (typeof name !== "string" || !name.trim()) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid plan name."
                });
            }

            data.name = name.trim();
        }

        if (duration !== undefined) {
            const value = Number(duration);

            if (!Number.isInteger(value) || value < 1 || value > 120) {
                return res.status(400).json({
                    success: false,
                    message: "Duration must be between 1 and 120 months."
                });
            }

            data.duration = value;
        }

        if (price !== undefined) {
            const value = Number(price);

            if (!Number.isFinite(value) || value <= 0 || value > 10000000) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid membership price."
                });
            }

            data.price = value;
        }

        if (description !== undefined) {
            data.description = description?.trim() || null;
        }

        const updatedPlan = await prisma.membershipPlan.update({
            where: {
                id: existingPlan.id
            },
            data
        });

        return res.status(200).json({
            success: true,
            message: "Membership plan updated successfully!",
            data: updatedPlan
        });

    } catch (error) {
        console.error("Update plan error:", error?.code || error?.name);

        return res.status(500).json({
            success: false,
            message: "Unable to update membership plan."
        });
    }
};
// ==========================================
// DATE HELPERS
// ==========================================

function getTodayIndia() {
    const parts = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Kolkata",
        year: "numeric",
        month: "2-digit",
        day: "2-digit"
    }).formatToParts(new Date());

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

function addMonths(date, months) {
    const year = date.getUTCFullYear();
    const month = date.getUTCMonth();
    const day = date.getUTCDate();

    const targetMonth = month + months;
    const targetYear = year + Math.floor(targetMonth / 12);
    const normalizedMonth = targetMonth % 12;

    const lastDay = new Date(
        Date.UTC(targetYear, normalizedMonth + 1, 0)
    ).getUTCDate();

    return new Date(Date.UTC(
        targetYear,
        normalizedMonth,
        Math.min(day, lastDay)
    ));
}

function parseDateOnly(value) {
    if (typeof value !== "string" ||
        !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
        return null;
    }

    const [year, month, day] = value.split("-").map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));

    if (
        date.getUTCFullYear() !== year ||
        date.getUTCMonth() !== month - 1 ||
        date.getUTCDate() !== day
    ) {
        return null;
    }

    return date;
}


// ==========================================
// ASSIGN MEMBERSHIP TO MEMBER
// ==========================================

export const assignMembership = async (req, res) => {
    try {
        const gymId = req.user.gymId;

        const { memberId, planId, startDate } = req.body ?? {};
        if (!memberId || !planId) {
            return res.status(400).json({
                success: false,
                message: "Member ID and Plan ID are required."
            });
        }

        const membershipStart = startDate
            ? parseDateOnly(startDate)
            : getTodayIndia();

        if (!membershipStart) {
            return res.status(400).json({
                success: false,
                message: "Start date must use YYYY-MM-DD format."
            });
        }

        const result = await prisma.$transaction(async (tx) => {

            await tx.$queryRaw`SELECT "id" FROM "Member" WHERE "id" = ${memberId} AND "gymId" = ${gymId} FOR UPDATE`;
            // Find member belonging to this gym
            const member = await tx.member.findFirst({
                where: {
                    id: memberId,
                    gymId
                }
            });

            if (!member) {
                throw new Error("MEMBER_NOT_FOUND");
            }

            // Find plan belonging to this gym
            const plan = await tx.membershipPlan.findFirst({
                where: {
                    id: planId,
                    gymId
                }
            });

            if (!plan) {
                throw new Error("PLAN_NOT_FOUND");
            }

            // Prevent overlapping active, pending, or frozen memberships
            const existingMembership = await tx.membership.findFirst({
                where: {
                    memberId,
                    gymId,
                    status: {
                        in: ["ACTIVE", "PENDING", "FROZEN"]
                    },
                    endDate: {
                        gte: membershipStart
                    }
                }
            });

            if (existingMembership) {
                throw new Error("ACTIVE_MEMBERSHIP_EXISTS");
            }

            // Calculate expiry date
            const expiryDate = addMonths(
                membershipStart,
                plan.duration
            );

            // Paid membership becomes active only after payment finalization
            const membership = await tx.membership.create({
                data: {
                    gymId,
                    memberId,
                    planId,
                    startDate: membershipStart,
                    endDate: expiryDate,
                    status: "PENDING"
                }
            });

            // Create pending payment record
            const payment = await tx.payment.create({
                data: {
                    gymId,
                    membershipId: membership.id,
                    amount: plan.price,
                    status: "PENDING",
                    createdBy: req.user.userId
                }
            });

            await paymentChanged(tx, payment.id);
            return {
                membership,
                payment,
                member,
                plan
            };
        });

        return res.status(201).json({
            success: true,
            message: "Membership assigned successfully!",
            data: {
                member: {
                    id: result.member.id,
                    name: result.member.name
                },
                plan: result.plan.name,
                membership: result.membership,
                payment: result.payment
            }
        });

    } catch (error) {
        console.error("Assign membership error:", error?.code || error?.name);

        const errors = {
            MEMBER_NOT_FOUND: [404, "Member not found in this gym."],
            PLAN_NOT_FOUND: [404, "Membership plan not found in this gym."],
            ACTIVE_MEMBERSHIP_EXISTS: [
                409,
                "Member already has an active or overlapping membership."
            ]
        };

        if (errors[error.message]) {
            return res.status(errors[error.message][0]).json({
                success: false,
                message: errors[error.message][1]
            });
        }

        return res.status(500).json({
            success: false,
            message: "Unable to assign membership."
        });
    }
};


// ==========================================
// GET ALL GYM MEMBERSHIPS
// ==========================================

export const getMemberships = async (req, res) => {
    try {
        const memberships = await prisma.membership.findMany({
            where: {
                gymId: req.user.gymId
            },
            include: {
                member: {
                    select: {
                        id: true,
                        name: true,
                        phone: true
                    }
                },
                plan: {
                    select: {
                        id: true,
                        name: true,
                        duration: true,
                        price: true
                    }
                },
                payments: true
            },
            orderBy: {
                createdAt: "desc"
            }
        });

        return res.status(200).json({
            success: true,
            count: memberships.length,
            data: memberships
        });

    } catch (error) {
        console.error("Get memberships error:", error?.code || error?.name);

        return res.status(500).json({
            success: false,
            message: "Unable to retrieve memberships."
        });
    }
};
