import { z } from "zod";

const name = z.string().trim().min(1).max(120);
const email = z.string().trim().email().max(254);
const password = z.string().min(12).refine(value => Buffer.byteLength(value) <= 72);
const phone = z.string().trim().regex(/^\+?\d{7,15}$/);
const address = z.string().trim().max(500).nullish();
const login = z.strictObject({ email, password: z.string().min(1).max(256) });
const member = z.strictObject({
    name, phone, email: email.or(z.literal("")).nullish(),
    dateOfBirth: z.string().max(32).nullish(), gender: z.enum(["MALE", "FEMALE", "OTHER"]).nullish()
});
const plan = z.strictObject({
    name, duration: z.union([z.number(), z.string().regex(/^\d+$/)]),
    price: z.union([z.number(), z.string()]).refine(value => /^\d{1,8}(\.\d{1,2})?$/.test(String(value))),
    description: z.string().max(1000).nullish()
});
const rules = [
    ["POST", /^\/auth\/(login|member-login)$/, login],
    ["POST", /^\/auth\/register-owner$/, z.strictObject({ gymName: name, ownerName: name,
        email, password, phone: phone.nullish(), address })],
    ["POST", /^\/gyms\/staff$/, z.strictObject({ name, email, password, role: z.enum(["MANAGER", "STAFF", "TRAINER"]) })],
    ["PATCH", /^\/gyms\/staff\/[^/]+$/, z.strictObject({ role: z.enum(["MANAGER", "STAFF", "TRAINER"]) })],
    ["PUT", /^\/gyms\/profile$/, z.strictObject({
        name, email: email.nullable(), phone: phone.nullable(), address,
        logoUrl: z.url({ protocol: /^https$/ }).nullable(),
        timezone: z.string().refine(value => {
            try { new Intl.DateTimeFormat("en", { timeZone: value }); return true; } catch { return false; }
        }), currency: z.literal("INR")
    }).partial()],
    ["POST", /^\/members$/, member],
    ["PATCH", /^\/members\/[^/]+$/, member.partial()],
    ["POST", /^\/members\/[^/]+\/login$/, z.strictObject({ password })],
    ["POST", /^\/membership-plans$/, plan],
    ["PATCH", /^\/membership-plans\/[^/]+$/, plan.partial()],
    ["POST", /^\/memberships\/assign$/, z.strictObject({ memberId: name, planId: name, startDate: z.iso.date().optional() })],
    ["POST", /^\/attendance\/manual$/, z.strictObject({ memberId: name, notes: z.string().max(500).nullish() })],
    ["POST", /^\/attendance\/scan$/, z.strictObject({ token: z.string().min(1).max(2048) })],
    ["PUT", /^\/automations\/[^/]+$/, z.strictObject({
        enabled: z.boolean().optional(),
        config: z.strictObject({
            reminderDays: z.array(z.int().min(0).max(365)).max(30).optional(),
            minAgeHours: z.int().min(0).max(8760).optional(), hour: z.int().min(0).max(23).optional(),
            channel: z.enum(["WHATSAPP", "GOOGLE_SHEETS"]).optional()
        }).optional()
    })]
];

export function validateRequest(req, res, next) {
    const invalid = () => res.status(400).json({ success: false, code: "INVALID_INPUT", message: "Check the submitted fields." });
    const path = req.path.replace(/\/+$/, "").toLowerCase();
    const rule = rules.find(([method, route]) => method === req.method && route.test(path));
    if (rule) {
        const result = rule[2].safeParse(req.body);
        if (!result.success || !Object.keys(result.data).length) return invalid();
        req.body = result.data;
    }
    const { from, to } = req.query;
    if (Object.values(req.query).some(q => typeof q !== "string" || q.length > 500)
        || [from, to].some(date => date !== undefined && !Number.isFinite(Date.parse(date)))
        || (from && to && Date.parse(from) > Date.parse(to))
        || [req.query.limit, req.query.page].some(n => n !== undefined && !/^[1-9]\d{0,5}$/.test(n))) {
        return invalid();
    }
    next();
}
