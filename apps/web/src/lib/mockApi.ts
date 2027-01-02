import { createHmac, randomBytes, randomUUID, scryptSync, timingSafeEqual } from "node:crypto";

type Role = "OWNER" | "MANAGER" | "STAFF" | "TRAINER" | "MEMBER";

interface Gym {
  id: string;
  name: string;
  slug: string;
  email: string;
  phone: string | null;
  address: string | null;
  timezone: string;
  currency: string;
  createdAt: string;
}

interface User {
  id: string;
  gymId: string;
  name: string;
  email: string;
  passwordHash: string;
  role: Role;
  createdAt: string;
}

interface Member {
  id: string;
  gymId: string;
  userId: string | null;
  name: string;
  phone: string;
  email: string | null;
  status: string;
  createdAt: string;
}

interface Plan {
  id: string;
  gymId: string;
  name: string;
  duration: number;
  price: number;
  createdAt: string;
}

interface Membership {
  id: string;
  gymId: string;
  memberId: string;
  planId: string;
  startDate: string;
  endDate: string;
  status: "PENDING" | "ACTIVE" | "EXPIRED" | "CANCELLED";
  createdAt: string;
}

interface Receipt {
  id: string;
  gymId: string;
  paymentId: string;
  receiptNumber: string;
  issuedAt: string;
}

interface Payment {
  id: string;
  gymId: string;
  membershipId: string;
  amount: number;
  currency: string;
  status: "PENDING" | "PAID" | "CANCELLED" | "FAILED";
  paymentMethod: string;
  transactionId: string | null;
  rejectionReason: string | null;
  paidAt: string | null;
  createdAt: string;
}

interface AttendanceRecord {
  id: string;
  gymId: string;
  memberId: string;
  method: string;
  checkIn: string;
}

interface AutomationConfig {
  gymId: string;
  workflowKey: string;
  enabled: boolean;
  updatedAt: string;
}

interface AutomationExecution {
  id: string;
  gymId: string;
  workflowKey: string;
  status: string;
  errorMessage: string | null;
  executedAt: string;
}

interface PaymentSettings {
  gymId: string;
  upiId: string | null;
  upiEnabled: boolean;
  cashEnabled: boolean;
  onlineEnabled: boolean;
}

interface Store {
  secret: string;
  gyms: Gym[];
  users: User[];
  members: Member[];
  plans: Plan[];
  memberships: Membership[];
  payments: Payment[];
  receipts: Receipt[];
  attendance: AttendanceRecord[];
  automationConfigs: AutomationConfig[];
  automationExecutions: AutomationExecution[];
  paymentSettings: PaymentSettings[];
  receiptCounter: number;
}

const DEFAULT_WORKFLOWS = [
  {
    workflowKey: "GOOGLE_SHEETS_MEMBER",
    name: "Member registration",
    description: "Sync new members to your gym’s Google Sheet via n8n."
  },
  {
    workflowKey: "PAYMENT_STATUS_UPDATE",
    name: "Payment and renewal updates",
    description: "Sync payment status and membership dates to Google Sheets via n8n."
  },
  {
    workflowKey: "NEW_MEMBER_WELCOME",
    name: "New Member Welcome",
    description: "Send WhatsApp welcome message when a new member registers."
  },
  {
    workflowKey: "MEMBERSHIP_EXPIRY_REMINDER",
    name: "Membership Expiry Reminders",
    description: "Notify members before their membership expires."
  },
  {
    workflowKey: "PAYMENT_PENDING_REMINDER",
    name: "Payment Pending Reminders",
    description: "Follow up on pending membership payments."
  },
  {
    workflowKey: "PAYMENT_CONFIRMATION",
    name: "Payment Confirmation & Receipt",
    description: "Send payment confirmation and receipt number upon verification."
  },
  {
    workflowKey: "DAILY_OWNER_REPORT",
    name: "Daily Owner Summary",
    description: "Send daily gym revenue, attendance, and expiry summary to owner."
  }
];

const globalForStore = globalThis as typeof globalThis & { __gymflowMockStore?: Store };

export function getStore(): Store {
  if (!globalForStore.__gymflowMockStore) {
    globalForStore.__gymflowMockStore = {
      secret: process.env.JWT_SECRET || randomBytes(32).toString("hex"),
      gyms: [],
      users: [],
      members: [],
      plans: [],
      memberships: [],
      payments: [],
      receipts: [],
      attendance: [],
      automationConfigs: [],
      automationExecutions: [],
      paymentSettings: [],
      receiptCounter: 1000
    };
  }
  return globalForStore.__gymflowMockStore;
}

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString("hex");
  const derived = scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const [salt, key] = storedHash.split(":");
  if (!salt || !key) return false;
  const derived = scryptSync(password, salt, 64);
  const expected = Buffer.from(key, "hex");
  if (derived.length !== expected.length) return false;
  return timingSafeEqual(derived, expected);
}

function base64Url(input: string | Buffer): string {
  return Buffer.from(input)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

export function signToken(payload: { sub: string; gymId: string; role: Role }): string {
  const store = getStore();
  const header = base64Url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const now = Math.floor(Date.now() / 1000);
  const body = base64Url(JSON.stringify({ ...payload, iat: now, exp: now + 3600 * 12 }));
  const sig = base64Url(createHmac("sha256", store.secret).update(`${header}.${body}`).digest());
  return `${header}.${body}.${sig}`;
}

export function verifyToken(authHeader: string | null): { userId: string; gymId: string; role: Role; name: string } | null {
  if (!authHeader?.startsWith("Bearer ")) return null;
  const token = authHeader.slice(7).trim();
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [header, body, sig] = parts;
  const store = getStore();
  const expectedSig = base64Url(createHmac("sha256", store.secret).update(`${header}.${body}`).digest());
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    if (!parsed.exp || parsed.exp < Math.floor(Date.now() / 1000)) return null;
    const user = store.users.find((u) => u.id === parsed.sub);
    if (!user || user.gymId !== parsed.gymId || user.role !== parsed.role) return null;
    return { userId: user.id, gymId: user.gymId, role: user.role, name: user.name };
  } catch {
    return null;
  }
}

export function buildWorkflows(store: Store, gymId: string) {
  return DEFAULT_WORKFLOWS.map((wf) => {
    const saved = store.automationConfigs.find((c) => c.gymId === gymId && c.workflowKey === wf.workflowKey);
    const lastExecution = store.automationExecutions
      .filter((e) => e.gymId === gymId && e.workflowKey === wf.workflowKey)
      .sort((a, b) => b.executedAt.localeCompare(a.executedAt))[0] || null;
    return {
      workflowKey: wf.workflowKey,
      name: wf.name,
      description: wf.description,
      enabled: saved ? saved.enabled : true,
      updatedAt: saved?.updatedAt || null,
      lastExecution
    };
  });
}

export function buildMinimalPdf(lines: string[]): Uint8Array {
  const escapePdf = (text: string) =>
    text.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
  const textOps = lines
    .map((line, i) => `BT /F1 ${i === 0 ? 18 : 11} Tf 50 ${760 - i * 24} Td (${escapePdf(line)}) Tj ET`)
    .join("\n");
  const objects = [
    "1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj",
    "2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj",
    "3 0 obj << /Type /Page /Parent 2 0 R /Resources << /Font << /F1 4 0 R >> >> /MediaBox [0 0 612 792] /Contents 5 0 R >> endobj",
    "4 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj",
    `5 0 obj << /Length ${Buffer.byteLength(textOps, "utf8")} >> stream\n${textOps}\nendstream endobj`
  ];
  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, "utf8"));
    pdf += `${obj}\n`;
  }
  const xrefPos = Buffer.byteLength(pdf, "utf8");
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i < offsets.length; i += 1) {
    pdf += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer << /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;
  return Buffer.from(pdf, "utf8");
}

export function createId() {
  return randomUUID();
}
