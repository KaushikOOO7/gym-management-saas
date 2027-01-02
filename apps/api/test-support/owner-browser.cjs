// Invoked only after the test API and Next server have acquired their ports.
const { chromium } = require("playwright-core");
const { randomUUID } = require("node:crypto");
const assert = require("node:assert/strict");
const id = randomUUID();
const pass = randomUUID();
const owner = id + "@example.test";
const member = "m" + owner;
let phase = "launch",
  count = 0;
const checked = (name) => {
  console.log("PASS", name);
  count++;
};
module.exports = async function checkOwnerSite() {
  const browser = await chromium.launch({ channel: "chrome", headless: true, chromiumSandbox: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 980 } });
  const errors = [];
  page.setDefaultTimeout(6000);
  page.on("pageerror", (e) => errors.push(e.name));
  page.on("response", (res) => {
    if (res.status() >= 400) console.log("HTTP", res.status());
  });
  const button = (name) => page.getByRole("button", { name, exact: true });
  const show = async (text) => page.getByText(text, { exact: true }).first().waitFor();
  const nav = async (path) => {
    phase = path;
    await page.locator('nav a[href="/' + path + '"]').click();
    await page.waitForURL("**/" + path);
  };
  const ph = (name) => page.getByPlaceholder(name);
  const fill = async (selector, value) => page.locator(selector).fill(value);
  const base = "http://127.0.0.1:3000";
  // A build made for another backend must never receive writes from these checks.
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin === base) return route.continue();
    if (["http://localhost:5000", "http://127.0.0.1:5000"].includes(url.origin)) {
      url.hostname = "127.0.0.1";
      return route.continue({ url: url.href });
    }
    return route.abort();
  });
  const download = async (label) => {
    const [item] = await Promise.all([page.waitForEvent("download"), button(label).click()]);
    const bytes = await require("node:fs/promises").readFile(await item.path());
    return bytes;
  };
  try {
    phase = "protected";
    await page.goto(base + "/");
    await page.waitForURL("**/login");
    checked("root and protected redirect");
    phase = "registration";
    await button("Register Gym").click();
    await ph("Iron Pulse Fitness").fill("QA Fitness");
    await ph("Aarav Sharma").fill("QA Owner");
    await fill("input[type=email]", owner);
    await fill("input[type=password]", pass);
    await button("Create Gym & Continue").click();
    await show("Total Members");
    checked("registration, login and dashboard");
    await nav("settings");
    await ph("Owner WhatsApp").fill("919999999999");
    await button("Save Gym Profile").click();
    await show("Gym profile saved.");
    await ph("yourgym@upi").fill("fixture@okaxis");
    await button("Save UPI Settings").click();
    await show("Payment settings saved.");
    await page.reload();
    await page.waitForFunction(
      () => document.querySelector('input[placeholder="yourgym@upi"]')?.value === "fixture@okaxis",
    );
    checked("settings save and reload");
    await nav("staff");
    await ph("Staff name").fill("QA Staff");
    await ph("Work email").fill("s" + owner);
    await fill("input[type=password]", randomUUID());
    await button("Add staff member").click();
    await show("QA Staff");
    const role = page.getByLabel("Role for QA Staff");
    const changed = page.waitForResponse(
      (r) => r.url().includes("/api/gyms/staff/") && r.request().method() === "PATCH",
    );
    await role.selectOption("MANAGER");
    assert.equal((await changed).status(), 200);
    await page.reload();
    await page.waitForFunction(
      () => document.querySelector('select[aria-label="Role for QA Staff"]')?.value === "MANAGER",
    );
    checked("staff creation and role change");
    await nav("members");
    await show("No members found.");
    await button("Add Member").click();
    await ph("Full Name").fill("QA Athlete");
    await ph("Phone (e.g.").fill("919999999990");
    await ph("Email (optional)").fill(member);
    await button("Save Member").click();
    await show("QA Athlete");
    await page.locator("summary").click();
    await ph("Member password").fill(randomUUID());
    await button("Enable").click();
    await show("Enabled");
    checked("member creation and mobile login provisioning");
    await nav("memberships");
    await ph("Plan Name").fill("QA Monthly");
    await button("Add Plan").click();
    await show("1 month");
    await page.locator("select[name=memberId]").selectOption({ index: 1 });
    await page.locator("select[name=planId]").selectOption({ index: 1 });
    await page.locator("select[name=paymentMethod]").selectOption("UPI");
    await button("Request payment").click();
    await show("PENDING");
    checked("plan and membership payment request");
    await nav("payments");
    await show("PENDING");
    assert.ok(await button("Verify").isDisabled());
    await ph("UTR / Ref").fill(id.replaceAll("-", ""));
    await button("Verify").click();
    await show("PAID");
    assert.ok((await download("Receipt PDF")).subarray(0, 4).toString() === "%PDF");
    checked("manual reference gate, payment, receipt PDF");
    await nav("attendance");
    await show("No check-ins yet.");
    await page.locator("select").selectOption({ index: 1 });
    await button("Record").click();
    await show("MANUAL");
    checked("manual check-in and history");
    await nav("automation");
    await show("Daily Owner Summary");
    await button("Run Now").last().click();
    await page
      .getByText(/QUEUED/)
      .last()
      .waitFor();
    await button("ENABLED").first().click();
    await show("PAUSED");
    checked("automation and pause");
    await nav("reports");
    await show("₹1,500");
    assert.ok((await download("Export all payments")).includes("QA Athlete"));
    checked("report and CSV");
    await nav("dashboard");
    await page.reload();
    await show("Monthly Revenue");
    await page.waitForFunction(() => document.querySelectorAll(".recharts-bar-rectangle").length > 0);
    await page.waitForTimeout(1800);
    await page.getByRole("button", { name: /Search/ }).click();
    await ph("Search members").fill("RCPT");
    const found = page.getByRole("button", { name: /Download PDF/ }).first();
    await found.waitFor();
    const [pdf] = await Promise.all([page.waitForEvent("download"), found.click()]);
    assert.ok(pdf.suggestedFilename().endsWith(".pdf"));
    await ph("Search members").fill("QA Athlete");
    await page
      .getByRole("link", { name: /QA Athlete/ })
      .first()
      .waitFor();
    await page.keyboard.press("Escape");
    checked("persisted dashboard and global search");
    phase = "mobile width";
    await page.setViewportSize({ width: 390, height: 844 });
    for (const path of [
      "dashboard",
      "members",
      "memberships",
      "payments",
      "attendance",
      "automation",
      "reports",
      "settings",
      "staff",
    ]) {
      phase = "mobile " + path;
      await button("Open navigation").click();
      await page
        .locator('nav a[href="/' + path + '"]:visible')
        .first()
        .click();
      await page.waitForURL("**/" + path);
      await page.waitForLoadState("networkidle");
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      assert.ok(overflow <= 1, "overflow " + overflow);
    }
    checked("navigation and overflow on all nine protected pages at 390px");
    phase = "logout";
    await button("Open navigation").click();
    await button("Sign out").click();
    await page.waitForURL("**/login");
    await fill("input[type=email]", owner);
    await fill("input[type=password]", pass);
    await button("Sign In to Dashboard").click();
    await show("Total Members");
    checked("logout and returning login");
    phase = "failure";
    await page.route("**/api/members?*", (route) => route.abort());
    await page.goto(base + "/members");
    await page.getByRole("alert").waitFor();
    checked("API failure visible to owner");
    assert.equal(errors.length, 0);
    checked("no page exceptions");
  } catch (e) {
    console.log("FAILED", phase, e.name, e.message?.startsWith("overflow") ? e.message : "", errors);
    process.exitCode = 1;
  } finally {
    console.log("Completed", count);
    await browser.close();
  }
};
