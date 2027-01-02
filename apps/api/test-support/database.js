import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { randomBytes } from "node:crypto";

const defaults = parseEnv(readFileSync(new URL("../.env.example", import.meta.url), "utf8"));
const url = new URL(process.env.TEST_DATABASE_URL || defaults.TEST_DATABASE_URL);
if (!["postgres:", "postgresql:"].includes(url.protocol)
    || !["localhost", "127.0.0.1"].includes(url.hostname)
    || url.port !== "55432" || url.pathname !== "/gym_management_test" || url.search) {
    throw new Error("Integration tests require the local GymFlow test database on port 55432.");
}
process.env.NODE_ENV = "test";
process.env.DATABASE_URL = url.href;
process.env.JWT_SECRET = randomBytes(32).toString("hex");
process.env.WHATSAPP_PROVIDER = "";
process.env.NOTIFICATION_WORKER_ENABLED = "false";
process.env.SHEETS_WEBHOOK_URL = "";
process.env.SHEETS_WEBHOOK_SECRET = "";
