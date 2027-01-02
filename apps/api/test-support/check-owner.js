import "./database.js";
import app from "../src/server.js";
import { prisma } from "../src/config/prisma.js";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import checkOwnerSite from "./owner-browser.cjs";

const api = app.listen(5000, "127.0.0.1");
await once(api, "listening");
const web = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1", "-p", "3000"], {
    cwd: new URL("../../web/", import.meta.url),
    env: { ...process.env, NODE_ENV: "production", NEXT_TELEMETRY_DISABLED: "1" }
});
try {
    // Wait for this process, never an unrelated site already listening on 3000.
    let ready = false;
    web.stdout.on("data", chunk => { if (chunk.toString().includes("Ready in")) ready = true; });
    for (let i = 0; i < 100 && !ready && web.exitCode === null; i++) await delay(150);
    if (!ready || web.exitCode !== null) throw new Error("Build apps/web and ensure port 3000 is free.");
    await checkOwnerSite();
} finally {
    web.kill();
    api.closeAllConnections();
    api.close();
    await prisma.$disconnect();
}
