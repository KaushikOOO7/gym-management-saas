import { NextRequest, NextResponse } from "next/server";
import {
  buildMinimalPdf,
  buildWorkflows,
  createId,
  getStore,
  hashPassword,
  signToken,
  verifyPassword,
  verifyToken
} from "@/lib/mockApi";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UPI_ID_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9._-]{1,63}@[a-zA-Z][a-zA-Z0-9.-]{1,63}$/;
const PHONE_PATTERN = /^\+?[0-9]{7,15}$/;
const SCHEDULED_WORKFLOWS = new Set([
  "MEMBERSHIP_EXPIRY_REMINDER",
  "PAYMENT_PENDING_REMINDER",
  "DAILY_OWNER_REPORT"
]);
const VALID_WORKFLOW_KEYS = new Set([
  "GOOGLE_SHEETS_MEMBER",
  "PAYMENT_STATUS_UPDATE",
  "NEW_MEMBER_WELCOME",
  "MEMBERSHIP_EXPIRY_REMINDER",
  "PAYMENT_PENDING_REMINDER",
  "PAYMENT_CONFIRMATION",
  "DAILY_OWNER_REPORT"
]);
const DUPLICATE_CHECKIN_WINDOW_MS = 4 * 60 * 60 * 1000;

function jsonError(message: string, status: number) {
  return NextResponse.json({ success: false, message }, { status });
}

function hasRole(role: string, allowed: string[]): boolean {
  return allowed.includes(role);
}

function decoratePayment(store: ReturnType<typeof getStore>, p: ReturnType<typeof getStore>["payments"][number]) {
  const membership = store.memberships.find((m) => m.id === p.membershipId);
  const member = membership ? store.members.find((mb) => mb.id === membership.memberId) : null;
  const plan = membership ? store.plans.find((pl) => pl.id === membership.planId) : null;
  const receipt = store.receipts.find((r) => r.paymentId === p.id) || null;
  return {
    ...p,
    receipt,
    membership: membership
      ? {
          ...membership,
          member: member ? { id: member.id, name: member.name, phone: member.phone } : null,
          plan: plan ? { id: plan.id, name: plan.name, price: plan.price } : null
        }
      : null
  };
}

function decorateMembership(store: ReturnType<typeof getStore>, m: ReturnType<typeof getStore>["memberships"][number]) {
  const member = store.members.find((mb) => mb.id === m.memberId);
  const plan = store.plans.find((pl) => pl.id === m.planId);
  return {
    ...m,
    member: member ? { id: member.id, name: member.name, phone: member.phone } : null,
    plan: plan ? { id: plan.id, name: plan.name, price: plan.price } : null
  };
}

async function handle(req: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  const { path } = await context.params;
  const route = path.join("/");
  const method = req.method.toUpperCase();
  const store = getStore();
  const url = req.nextUrl;

  if (route === "health" && method === "GET") {
    return NextResponse.json({ success: true, api: "healthy", database: "in-memory-mock" });
  }

  let body: Record<string, any> = {};
  if (["POST", "PUT", "PATCH"].includes(method)) {
    try {
      body = await req.json();
    } catch {
      body = {};
    }
  }

  // Auth routes
  if (route === "auth/register-owner" && method === "POST") {
    const gymName = String(body.gymName || "").trim();
    const ownerName = String(body.ownerName || "").trim();
    const email = String(body.email || "").trim().toLowerCase();
    const password = String(body.password || "");
    if (!gymName || !ownerName || !email || !password) {
      return jsonError("Please provide all required fields.", 400);
    }
    if (gymName.length > 120 || ownerName.length > 120 || email.length > 254) {
      return jsonError("Submitted field exceeds maximum length.", 400);
    }
    if (password.length < 12 || Buffer.byteLength(password) > 72) {
      return jsonError("Password must be between 12 and 72 characters.", 400);
    }
    if (store.users.some((u) => u.email === email)) {
      return jsonError("This email is already registered.", 409);
    }
    const now = new Date().toISOString();
    const gym = {
      id: createId(),
      name: gymName,
      slug: `${gymName.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${createId().slice(0, 8)}`,
      email,
      phone: body.phone ? String(body.phone).trim() : null,
      address: body.address ? String(body.address).trim() : null,
      timezone: "Asia/Kolkata",
      currency: "INR",
      createdAt: now
    };
    const owner = {
      id: createId(),
      gymId: gym.id,
      name: ownerName,
      email,
      passwordHash: hashPassword(password),
      role: "OWNER" as const,
      createdAt: now
    };
    store.gyms.push(gym);
    store.users.push(owner);
    store.paymentSettings.push({
      gymId: gym.id,
      upiId: null,
      upiEnabled: false,
      cashEnabled: true,
      onlineEnabled: false
    });
    return NextResponse.json(
      {
        success: true,
        message: "Gym and owner registered successfully!",
        data: {
          gym,
          owner: { id: owner.id, name: owner.name, email: owner.email, role: owner.role, gymId: owner.gymId, createdAt: owner.createdAt }
        }
      },
      { status: 201 }
    );
  }

  if ((route === "auth/login" || route === "auth/member-login") && method === "POST") {
    const email = String(body.email || "").trim().toLowerCase();
    const password = String(body.password || "");
    if (!email || !password) return jsonError("Email and password are required.", 400);
    const allowedRoles = route === "auth/member-login" ? ["MEMBER"] : ["OWNER", "MANAGER", "STAFF", "TRAINER"];
    const user = store.users.find((u) => u.email === email);
    if (!user || !allowedRoles.includes(user.role) || !verifyPassword(password, user.passwordHash)) {
      return jsonError("Invalid email or password.", 401);
    }
    const token = signToken({ sub: user.id, gymId: user.gymId, role: user.role });
    return NextResponse.json({
      success: true,
      message: "Login successful.",
      data: {
        token,
        user: { id: user.id, name: user.name, email: user.email, role: user.role, gymId: user.gymId }
      }
    });
  }

  // Authenticated routes
  const viewer = verifyToken(req.headers.get("authorization"));
  if (!viewer) return jsonError("Authentication required. Please log in.", 401);
  const gymId = viewer.gymId;
  const gym = store.gyms.find((g) => g.id === gymId);
  if (!gym) return jsonError("Gym not found.", 404);

  // Gym profile & staff
  if (route === "gyms/profile" && method === "GET") {
    return NextResponse.json({
      success: true,
      data: gym,
      viewer: { id: viewer.userId, name: viewer.name, role: viewer.role }
    });
  }

  if (route === "gyms/profile" && method === "PUT") {
    if (!hasRole(viewer.role, ["OWNER"])) return jsonError("Only owners can update the gym profile.", 403);
    if (body.name) gym.name = String(body.name).trim().slice(0, 120);
    if (body.phone !== undefined) {
      const cleaned = body.phone ? String(body.phone).trim() : null;
      if (cleaned && !PHONE_PATTERN.test(cleaned)) return jsonError("Enter a valid phone number.", 400);
      gym.phone = cleaned;
    }
    return NextResponse.json({ success: true, data: gym });
  }

  if (route === "gyms/staff" && method === "GET") {
    if (!hasRole(viewer.role, ["OWNER", "MANAGER"])) return jsonError("Forbidden.", 403);
    const data = store.users
      .filter((u) => u.gymId === gymId && u.role !== "MEMBER")
      .map((u) => ({ id: u.id, name: u.name, email: u.email, role: u.role }));
    return NextResponse.json({ success: true, data });
  }

  if (route === "gyms/staff" && method === "POST") {
    if (!hasRole(viewer.role, ["OWNER"])) return jsonError("Only owners can add staff.", 403);
    const name = String(body.name || "").trim();
    const email = String(body.email || "").trim().toLowerCase();
    const password = String(body.password || "");
    const role = ["STAFF", "MANAGER", "TRAINER"].includes(body.role) ? body.role : null;
    if (!name || !email || !role || password.length < 12 || Buffer.byteLength(password) > 72) {
      return jsonError("Provide name, email, valid role, and 12-72 character password.", 400);
    }
    if (store.users.some((u) => u.email === email)) return jsonError("Email already exists.", 409);
    const staff = { id: createId(), gymId, name, email, passwordHash: hashPassword(password), role, createdAt: new Date().toISOString() };
    store.users.push(staff);
    return NextResponse.json({ success: true, data: { id: staff.id, name: staff.name, email: staff.email, role: staff.role } }, { status: 201 });
  }

  if (path[0] === "gyms" && path[1] === "staff" && path[2] && method === "PATCH") {
    if (!hasRole(viewer.role, ["OWNER"])) return jsonError("Only owners can update roles.", 403);
    const target = store.users.find((u) => u.id === path[2] && u.gymId === gymId && u.role !== "OWNER" && u.role !== "MEMBER");
    if (!target) return jsonError("Staff member not found.", 404);
    if (!["STAFF", "MANAGER", "TRAINER"].includes(body.role)) return jsonError("Invalid role.", 400);
    target.role = body.role;
    return NextResponse.json({ success: true, data: { id: target.id, name: target.name, email: target.email, role: target.role } });
  }

  // Payment settings
  if (route === "payment-settings" && method === "GET") {
    if (!hasRole(viewer.role, ["OWNER", "MANAGER"])) return jsonError("Forbidden.", 403);
    const settings = store.paymentSettings.find((s) => s.gymId === gymId) || {
      gymId, upiId: null, upiEnabled: false, cashEnabled: true, onlineEnabled: false
    };
    return NextResponse.json({ success: true, data: settings });
  }

  if (route === "payment-settings" && method === "PUT") {
    if (!hasRole(viewer.role, ["OWNER", "MANAGER"])) return jsonError("Forbidden.", 403);
    const upiId = body.upiId ? String(body.upiId).trim().toLowerCase() : null;
    if (upiId && (upiId.length > 100 || !UPI_ID_PATTERN.test(upiId))) {
      return jsonError("Invalid UPI ID format.", 400);
    }
    let settings = store.paymentSettings.find((s) => s.gymId === gymId);
    if (!settings) {
      settings = { gymId, upiId: null, upiEnabled: false, cashEnabled: true, onlineEnabled: false };
      store.paymentSettings.push(settings);
    }
    settings.upiId = upiId;
    settings.upiEnabled = Boolean(body.upiEnabled && settings.upiId);
    return NextResponse.json({ success: true, data: settings });
  }

  // Members
  if (route === "members" && method === "GET") {
    if (!hasRole(viewer.role, ["OWNER", "MANAGER", "STAFF"])) return jsonError("Forbidden.", 403);
    const search = (url.searchParams.get("search") || "").trim().toLowerCase();
    const page = Math.max(1, Number(url.searchParams.get("page") || "1") || 1);
    const pageSize = 20;
    const filtered = store.members
      .filter((m) => m.gymId === gymId)
      .filter((m) => !search || m.name.toLowerCase().includes(search) || m.phone.includes(search) || (m.email || "").toLowerCase().includes(search))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
    const slice = filtered.slice((page - 1) * pageSize, page * pageSize);
    return NextResponse.json({
      success: true,
      data: slice,
      pagination: { page, totalPages, total: filtered.length }
    });
  }

  if (route === "members" && method === "POST") {
    if (!hasRole(viewer.role, ["OWNER", "MANAGER", "STAFF"])) return jsonError("Forbidden.", 403);
    const name = String(body.name || "").trim();
    const phone = String(body.phone || "").trim();
    const email = body.email ? String(body.email).trim().toLowerCase() : null;
    if (!name || !phone || !PHONE_PATTERN.test(phone)) return jsonError("Valid name and phone number are required.", 400);
    if (store.members.some((m) => m.gymId === gymId && m.phone === phone)) {
      return jsonError("A member with this phone already exists.", 409);
    }
    const member = { id: createId(), gymId, userId: null, name: name.slice(0, 120), phone, email, status: "ACTIVE", createdAt: new Date().toISOString() };
    store.members.push(member);
    return NextResponse.json({ success: true, data: member }, { status: 201 });
  }

  if (path[0] === "members" && path[1] && path[2] === "login" && method === "POST") {
    if (!hasRole(viewer.role, ["OWNER", "MANAGER"])) return jsonError("Only owners or managers can enable member login.", 403);
    const member = store.members.find((m) => m.id === path[1] && m.gymId === gymId);
    if (!member || !member.email || member.status !== "ACTIVE" || member.userId) {
      return jsonError("An active member with an email and no existing login is required.", 409);
    }
    const email = member.email.toLowerCase();
    if (store.users.some((u) => u.email === email)) return jsonError("This email is already registered.", 409);
    const password = String(body.password || "");
    if (password.length < 12 || Buffer.byteLength(password) > 72) {
      return jsonError("Password must be between 12 and 72 characters.", 400);
    }
    const user = { id: createId(), gymId, name: member.name, email, passwordHash: hashPassword(password), role: "MEMBER" as const, createdAt: new Date().toISOString() };
    store.users.push(user);
    member.userId = user.id;
    return NextResponse.json({ success: true, data: member }, { status: 201 });
  }

  // Plans & Memberships
  if (route === "membership-plans" && method === "GET") {
    if (!hasRole(viewer.role, ["OWNER", "MANAGER", "STAFF"])) return jsonError("Forbidden.", 403);
    return NextResponse.json({ success: true, data: store.plans.filter((p) => p.gymId === gymId) });
  }

  if (route === "membership-plans" && method === "POST") {
    if (!hasRole(viewer.role, ["OWNER", "MANAGER"])) return jsonError("Forbidden.", 403);
    const name = String(body.name || "").trim();
    const duration = Number(body.duration);
    const price = Number(body.price);
    if (!name || !Number.isInteger(duration) || duration < 1 || duration > 120 || !Number.isFinite(price) || price <= 0 || price > 10_000_000) {
      return jsonError("Provide valid plan name, duration (1-120 months), and price.", 400);
    }
    const plan = { id: createId(), gymId, name: name.slice(0, 120), duration, price, createdAt: new Date().toISOString() };
    store.plans.push(plan);
    return NextResponse.json({ success: true, data: plan }, { status: 201 });
  }

  if (route === "memberships" && method === "GET") {
    if (!hasRole(viewer.role, ["OWNER", "MANAGER", "STAFF"])) return jsonError("Forbidden.", 403);
    const data = store.memberships
      .filter((m) => m.gymId === gymId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((m) => decorateMembership(store, m));
    return NextResponse.json({ success: true, data });
  }

  // Payments & Receipts
  if (route === "payments" && method === "GET") {
    if (!hasRole(viewer.role, ["OWNER", "MANAGER", "STAFF"])) return jsonError("Forbidden.", 403);
    const data = store.payments
      .filter((p) => p.gymId === gymId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((p) => decoratePayment(store, p));
    return NextResponse.json({ success: true, data });
  }

  if (route === "payments" && method === "POST") {
    if (!hasRole(viewer.role, ["OWNER", "MANAGER", "STAFF"])) return jsonError("Forbidden.", 403);
    const member = store.members.find((m) => m.id === body.memberId && m.gymId === gymId);
    const plan = store.plans.find((p) => p.id === body.planId && p.gymId === gymId);
    if (!member || !plan) return jsonError("Select a valid member and plan.", 400);
    const paymentMethod = ["CASH", "UPI"].includes(String(body.paymentMethod)) ? String(body.paymentMethod) : "CASH";
    const now = new Date();
    const end = new Date(now);
    end.setMonth(end.getMonth() + plan.duration);
    const membership = {
      id: createId(),
      gymId,
      memberId: member.id,
      planId: plan.id,
      startDate: now.toISOString(),
      endDate: end.toISOString(),
      status: "PENDING" as const,
      createdAt: now.toISOString()
    };
    const payment = {
      id: createId(),
      gymId,
      membershipId: membership.id,
      amount: plan.price,
      currency: "INR",
      status: "PENDING" as const,
      paymentMethod,
      transactionId: null,
      rejectionReason: null,
      paidAt: null,
      createdAt: now.toISOString()
    };
    store.memberships.push(membership);
    store.payments.push(payment);
    return NextResponse.json({ success: true, data: decoratePayment(store, payment) }, { status: 201 });
  }

  if (path[0] === "payments" && path[1] && path[2] === "verify" && method === "POST") {
    if (!hasRole(viewer.role, ["OWNER", "MANAGER", "STAFF"])) return jsonError("Forbidden.", 403);
    const payment = store.payments.find((p) => p.id === path[1] && p.gymId === gymId);
    if (!payment) return jsonError("Payment not found.", 404);
    if (payment.status !== "PENDING") return jsonError("Payment is not pending.", 409);
    const ref = String(body.transactionReference || "").trim().toUpperCase();
    if (!/^[A-Z0-9]{8,40}$/.test(ref)) return jsonError("Enter a valid transaction reference (8-40 alphanumeric chars).", 400);
    if (store.payments.some((p) => p.gymId === gymId && p.transactionId === ref)) {
      return jsonError("This transaction reference has already been used.", 409);
    }
    payment.status = "PAID";
    payment.transactionId = ref;
    payment.paidAt = new Date().toISOString();
    const membership = store.memberships.find((m) => m.id === payment.membershipId);
    if (membership) membership.status = "ACTIVE";
    store.receiptCounter += 1;
    const receipt = {
      id: createId(),
      gymId,
      paymentId: payment.id,
      receiptNumber: `GF-${store.receiptCounter}`,
      issuedAt: new Date().toISOString()
    };
    store.receipts.push(receipt);
    return NextResponse.json({ success: true, message: "Payment verified and membership activated.", data: decoratePayment(store, payment) });
  }

  if (path[0] === "payments" && path[1] && path[2] === "reject" && method === "POST") {
    if (!hasRole(viewer.role, ["OWNER", "MANAGER", "STAFF"])) return jsonError("Forbidden.", 403);
    const payment = store.payments.find((p) => p.id === path[1] && p.gymId === gymId);
    if (!payment) return jsonError("Payment not found.", 404);
    if (payment.status !== "PENDING") return jsonError("Only pending payments can be rejected.", 409);
    payment.status = "CANCELLED";
    payment.rejectionReason = String(body.reason || "Rejected by owner").slice(0, 500);
    const membership = store.memberships.find((m) => m.id === payment.membershipId);
    if (membership) membership.status = "CANCELLED";
    return NextResponse.json({ success: true, data: decoratePayment(store, payment) });
  }

  if (path[0] === "receipts" && path[1] && path[2] === "pdf" && method === "GET") {
    if (!hasRole(viewer.role, ["OWNER", "MANAGER", "STAFF"])) return jsonError("Forbidden.", 403);
    const receipt = store.receipts.find((r) => r.id === path[1] && r.gymId === gymId);
    if (!receipt) return jsonError("Receipt not found.", 404);
    const payment = store.payments.find((p) => p.id === receipt.paymentId);
    const decorated = payment ? decoratePayment(store, payment) : null;
    const safeFilename = receipt.receiptNumber.replace(/[^A-Za-z0-9._-]/g, "_");
    const pdfBytes = buildMinimalPdf([
      `${gym.name} - Payment Receipt`,
      `Receipt Number: ${receipt.receiptNumber}`,
      `Member: ${decorated?.membership?.member?.name || "Member"}`,
      `Plan: ${decorated?.membership?.plan?.name || "Membership"}`,
      `Amount Paid: INR ${Number(decorated?.amount || 0).toFixed(2)}`,
      `Reference: ${decorated?.transactionId || "N/A"}`,
      `Issued: ${new Date(receipt.issuedAt).toLocaleString()}`
    ]);
    return new NextResponse(Buffer.from(pdfBytes), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "X-Content-Type-Options": "nosniff",
        "Content-Disposition": `attachment; filename="${safeFilename}.pdf"`
      }
    });
  }

  // Attendance
  if (route === "attendance" && method === "GET") {
    if (!hasRole(viewer.role, ["OWNER", "MANAGER", "STAFF", "TRAINER"])) return jsonError("Forbidden.", 403);
    const records = store.attendance
      .filter((a) => a.gymId === gymId)
      .sort((a, b) => b.checkIn.localeCompare(a.checkIn))
      .map((a) => ({
        ...a,
        member: store.members.find((m) => m.id === a.memberId) || null
      }));
    return NextResponse.json({ success: true, data: { records } });
  }

  if (route === "attendance/scan" && method === "POST") {
    if (!hasRole(viewer.role, ["OWNER", "MANAGER", "STAFF", "TRAINER"])) return jsonError("Forbidden.", 403);
    const token = String(body.token || "").trim();
    if (!token) return jsonError("QR pass token is required.", 400);
    const member = store.members.find((m) => m.gymId === gymId && (m.id === token || m.phone === token));
    if (!member) return jsonError("Pass not recognized for this gym.", 404);
    const now = Date.now();
    const hasActive = store.memberships.some(
      (m) => m.gymId === gymId && m.memberId === member.id && m.status === "ACTIVE" && new Date(m.endDate).getTime() >= now
    );
    if (!hasActive) return jsonError("Member does not have an active, unexpired membership.", 403);
    const recent = store.attendance.some(
      (a) => a.gymId === gymId && a.memberId === member.id && now - new Date(a.checkIn).getTime() < DUPLICATE_CHECKIN_WINDOW_MS
    );
    if (recent) return jsonError("Member already checked in recently.", 409);
    const rec = { id: createId(), gymId, memberId: member.id, method: "QR", checkIn: new Date(now).toISOString() };
    store.attendance.push(rec);
    return NextResponse.json({ success: true, message: `${member.name} checked in via QR.`, data: rec }, { status: 201 });
  }

  if (route === "attendance/manual" && method === "POST") {
    if (!hasRole(viewer.role, ["OWNER", "MANAGER", "STAFF"])) return jsonError("Forbidden.", 403);
    const member = store.members.find((m) => m.id === body.memberId && m.gymId === gymId);
    if (!member) return jsonError("Select a valid member.", 404);
    const now = Date.now();
    const hasActive = store.memberships.some(
      (m) => m.gymId === gymId && m.memberId === member.id && m.status === "ACTIVE" && new Date(m.endDate).getTime() >= now
    );
    if (!hasActive) return jsonError("Member does not have an active, unexpired membership.", 403);
    const recent = store.attendance.some(
      (a) => a.gymId === gymId && a.memberId === member.id && now - new Date(a.checkIn).getTime() < DUPLICATE_CHECKIN_WINDOW_MS
    );
    if (recent) return jsonError("Member already checked in recently.", 409);
    const rec = { id: createId(), gymId, memberId: member.id, method: "MANUAL", checkIn: new Date(now).toISOString() };
    store.attendance.push(rec);
    return NextResponse.json({ success: true, message: `${member.name} checked in manually.`, data: rec }, { status: 201 });
  }

  // Automations
  if (route === "automations" && method === "GET") {
    if (!hasRole(viewer.role, ["OWNER", "MANAGER"])) return jsonError("Forbidden.", 403);
    const workflows = buildWorkflows(store, gymId);
    const executions = store.automationExecutions.filter((e) => e.gymId === gymId).slice(-30).reverse();
    return NextResponse.json({
      success: true,
      data: {
        workflows,
        executions,
        deliveryStats: { PENDING: 0, SENT: 0, FAILED: 0 }
      }
    });
  }

  if (path[0] === "automations" && path[1] && !path[2] && method === "PUT") {
    if (!hasRole(viewer.role, ["OWNER", "MANAGER"])) return jsonError("Forbidden.", 403);
    const workflowKey = path[1];
    if (!VALID_WORKFLOW_KEYS.has(workflowKey)) return jsonError("Invalid workflowKey.", 400);
    let config = store.automationConfigs.find((c) => c.gymId === gymId && c.workflowKey === workflowKey);
    if (!config) {
      config = { gymId, workflowKey, enabled: true, updatedAt: new Date().toISOString() };
      store.automationConfigs.push(config);
    }
    if (typeof body.enabled === "boolean") config.enabled = body.enabled;
    config.updatedAt = new Date().toISOString();
    return NextResponse.json({ success: true, data: config });
  }

  if (path[0] === "automations" && path[1] && path[2] === "run" && method === "POST") {
    if (!hasRole(viewer.role, ["OWNER", "MANAGER"])) return jsonError("Forbidden.", 403);
    const workflowKey = path[1];
    if (!SCHEDULED_WORKFLOWS.has(workflowKey)) return jsonError("Only scheduled workflows can be run manually.", 400);
    const config = store.automationConfigs.find((c) => c.gymId === gymId && c.workflowKey === workflowKey);
    if (config?.enabled === false) return jsonError("This workflow is paused.", 409);
    const execution = {
      id: createId(),
      gymId,
      workflowKey,
      status: "QUEUED_PREVIEW",
      errorMessage: "External delivery providers (WhatsApp / n8n) are not configured in preview mode.",
      executedAt: new Date().toISOString()
    };
    store.automationExecutions.push(execution);
    return NextResponse.json({ success: true, data: { execution } });
  }

  // Dashboard
  if (route === "dashboard/overview" && method === "GET") {
    if (!hasRole(viewer.role, ["OWNER", "MANAGER", "STAFF"])) return jsonError("Forbidden.", 403);
    const now = new Date();
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const in7Days = new Date(now.getTime() + 7 * 86_400_000);
    const gymMembers = store.members.filter((m) => m.gymId === gymId);
    const gymMemberships = store.memberships.filter((m) => m.gymId === gymId);
    const gymPayments = store.payments.filter((p) => p.gymId === gymId);
    const gymAttendance = store.attendance.filter((a) => a.gymId === gymId);
    const activeMemberships = gymMemberships.filter((m) => m.status === "ACTIVE" && new Date(m.endDate) >= startOfToday);
    const expiringSoon = activeMemberships
      .filter((m) => new Date(m.endDate) <= in7Days)
      .map((m) => decorateMembership(store, m));
    const pendingPayments = gymPayments
      .filter((p) => p.status === "PENDING")
      .map((p) => decoratePayment(store, p));
    const monthlyRevenue = gymPayments
      .filter((p) => p.status === "PAID" && p.paidAt && new Date(p.paidAt) >= startOfMonth)
      .reduce((sum, p) => sum + Number(p.amount), 0);
    const todayCheckIns = gymAttendance.filter((a) => new Date(a.checkIn) >= startOfToday).length;

    const months = Array.from({ length: 6 }, (_, idx) => {
      const d = new Date(now.getFullYear(), now.getMonth() - (5 - idx), 1);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
      return { key, month: d.toLocaleString("en-US", { month: "short" }), members: 0, revenue: 0 };
    });
    for (const m of gymMembers) {
      const key = m.createdAt.slice(0, 7);
      const bucket = months.find((b) => b.key === key);
      if (bucket) bucket.members += 1;
    }
    for (const p of gymPayments) {
      if (p.status !== "PAID" || !p.paidAt) continue;
      const key = p.paidAt.slice(0, 7);
      const bucket = months.find((b) => b.key === key);
      if (bucket) bucket.revenue += Number(p.amount);
    }

    const recentActivity = [
      ...gymMembers.slice(-5).map((m) => ({
        id: `member-${m.id}`,
        type: "MEMBER_REGISTERED",
        title: `${m.name} joined the gym`,
        timestamp: m.createdAt
      })),
      ...gymPayments
        .filter((p) => p.status === "PAID")
        .slice(-5)
        .map((p) => {
          const d = decoratePayment(store, p);
          return {
            id: `payment-${p.id}`,
            type: "PAYMENT_VERIFIED",
            title: `Payment of ₹${Number(p.amount)} verified for ${d.membership?.member?.name || "Member"}`,
            timestamp: p.paidAt || p.createdAt
          };
        }),
      ...gymAttendance.slice(-5).map((a) => ({
        id: `attendance-${a.id}`,
        type: "ATTENDANCE_CHECKIN",
        title: `${store.members.find((m) => m.id === a.memberId)?.name || "Member"} checked in (${a.method})`,
        timestamp: a.checkIn
      }))
    ]
      .sort((a, b) => b.timestamp.localeCompare(a.timestamp))
      .slice(0, 10);

    return NextResponse.json({
      success: true,
      data: {
        kpis: {
          totalMembers: gymMembers.length,
          memberChangePct: null,
          monthlyRevenue,
          revenueChangePct: null,
          activeMemberships: activeMemberships.length,
          expiringSoonCount: expiringSoon.length,
          pendingPaymentsCount: pendingPayments.length
        },
        analytics: {
          memberGrowth: months.map(({ month, members }) => ({ month, members })),
          revenueTrend: months.map(({ month, revenue }) => ({ month, revenue })),
          attendanceToday: {
            checkedIn: todayCheckIns,
            activeMembers: activeMemberships.length,
            rate: activeMemberships.length > 0 ? Math.min(100, Math.round((todayCheckIns / activeMemberships.length) * 100)) : 0
          }
        },
        expiringMemberships: expiringSoon,
        pendingPayments,
        recentActivity
      }
    });
  }

  if (route === "dashboard/search" && method === "GET") {
    if (!hasRole(viewer.role, ["OWNER", "MANAGER", "STAFF"])) return jsonError("Forbidden.", 403);
    const q = (url.searchParams.get("q") || "").trim().toLowerCase();
    if (q.length < 2) return NextResponse.json({ success: true, data: { members: [], payments: [], receipts: [] } });
    const members = store.members.filter(
      (m) => m.gymId === gymId && (m.name.toLowerCase().includes(q) || m.phone.includes(q) || (m.email || "").toLowerCase().includes(q))
    );
    const payments = store.payments
      .filter((p) => p.gymId === gymId)
      .map((p) => decoratePayment(store, p))
      .filter(
        (p) =>
          (p.transactionId || "").toLowerCase().includes(q) ||
          (p.membership?.member?.name || "").toLowerCase().includes(q)
      );
    const receipts = store.receipts.filter((r) => r.gymId === gymId && r.receiptNumber.toLowerCase().includes(q));
    return NextResponse.json({ success: true, data: { members, payments, receipts } });
  }

  if (route === "dashboard/reports/summary" && method === "GET") {
    if (!hasRole(viewer.role, ["OWNER", "MANAGER"])) return jsonError("Forbidden.", 403);
    const from = new Date(Date.now() - 30 * 86_400_000);
    const to = new Date();
    const payments = store.payments.filter((p) => p.gymId === gymId && new Date(p.createdAt) >= from);
    const verifiedRevenue = payments.filter((p) => p.status === "PAID").reduce((s, p) => s + Number(p.amount), 0);
    return NextResponse.json({
      success: true,
      data: {
        range: { from: from.toISOString(), to: to.toISOString() },
        summary: {
          verifiedRevenue,
          totalPayments: payments.length,
          paidPayments: payments.filter((p) => p.status === "PAID").length,
          pendingPayments: payments.filter((p) => p.status === "PENDING").length,
          newMembers: store.members.filter((m) => m.gymId === gymId && new Date(m.createdAt) >= from).length,
          newMemberships: store.memberships.filter((m) => m.gymId === gymId && new Date(m.createdAt) >= from).length,
          attendanceCheckIns: store.attendance.filter((a) => a.gymId === gymId && new Date(a.checkIn) >= from).length
        },
        payments: payments.map((p) => decoratePayment(store, p))
      }
    });
  }

  if (route === "dashboard/reports/payments.csv" && method === "GET") {
    if (!hasRole(viewer.role, ["OWNER", "MANAGER"])) return jsonError("Forbidden.", 403);
    const payments = store.payments.filter((p) => p.gymId === gymId).map((p) => decoratePayment(store, p));
    const esc = (v: unknown) => `"${String(v ?? "").replace(/^([=+@\-\t\r])/, "'$1").replace(/"/g, '""')}"`;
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
        p.paymentMethod,
        p.transactionId || "",
        p.paidAt || p.createdAt
      ]
        .map(esc)
        .join(",")
    );
    return new NextResponse([header, ...rows].join("\n"), {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "X-Content-Type-Options": "nosniff",
        "Content-Disposition": `attachment; filename="gymflow-payments-${new Date().toISOString().slice(0, 10)}.csv"`
      }
    });
  }

  return jsonError(`Route /api/${route} not found.`, 404);
}

export const GET = handle;
export const POST = handle;
export const PUT = handle;
export const PATCH = handle;
export const DELETE = handle;
