import AxeBuilder from "@axe-core/playwright";
import { chromium, expect, test, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import QRCode from "qrcode";

const SHOTS = process.env.SHOTS || ".e2e/shots";
const base = "http://localhost:3302";

async function shot(page: Page, name: string, axe = true) {
  await page.waitForTimeout(350);
  for (const [w, h] of [[1440, 900], [360, 740]]) {
    await page.setViewportSize({ width: w, height: h });
    await page.waitForTimeout(250);
    await page.screenshot({ path: `${SHOTS}/${name}-${w}.png`, fullPage: !/scan|landing|verdict/.test(name) });
    const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect.soft(over, `${name} scrolls sideways at ${w}`).toBeLessThanOrEqual(0);
    if (axe) {
      const res = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
      expect.soft(res.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).slice(0, 4).join(" | ")}`), `${name} at ${w}`).toEqual([]);
    }
  }
  await page.setViewportSize({ width: 1440, height: 900 });
}

/** A still video of one QR code, fed to Chrome as its camera. */
function qrVideo(text: string, path: string) {
  const qr = QRCode.create(text, { errorCorrectionLevel: "M" });
  const n = qr.modules.size, W = 640, H = 480, k = Math.floor(400 / (n + 8));
  const y = Buffer.alloc(W * H, 235);
  const x0 = (W - n * k) >> 1, y0 = (H - n * k) >> 1;
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++)
      if (qr.modules.get(r, c)) for (let i = 0; i < k; i++) y.fill(16, (y0 + r * k + i) * W + x0 + c * k, (y0 + r * k + i) * W + x0 + (c + 1) * k);
  const frame = Buffer.concat([Buffer.from("FRAME\n"), y, Buffer.alloc((W * H) / 2, 128)]);
  writeFileSync(path, Buffer.concat([Buffer.from(`YUV4MPEG2 W${W} H${H} F10:1 Ip A1:1 C420jpeg\n`), ...Array(10).fill(frame)]));
}

test("an event from form to sheet", async ({ page, browser }) => {
  const link = execFileSync(".e2e/formsette", ["admin", "asha@example.edu"], { env: { ...process.env, FORMSETTE_DB: ".e2e/db", FORMSETTE_BASE_URL: base } }).toString().trim();

  await page.goto("/");
  await expect(page.getByRole("heading", { name: "From the form to the signed sheet" })).toBeVisible();
  await page.waitForTimeout(1200);
  await shot(page, "landing-hero");
  for (const i of [1, 2, 4, 5, 6, 7]) {
    await page.evaluate((i) => {
      const s = document.querySelectorAll<HTMLElement>(".step")[i];
      window.scrollTo(0, s.getBoundingClientRect().top + scrollY);
    }, i);
    await page.waitForTimeout(2600);
    await page.screenshot({ path: `${SHOTS}/landing-${i}.png` });
  }
  await page.setViewportSize({ width: 360, height: 740 });
  await page.waitForTimeout(2600);
  await page.evaluate(() => window.scrollTo(0, document.querySelectorAll<HTMLElement>(".step")[5].getBoundingClientRect().top + scrollY));
  await page.waitForTimeout(2600);
  await page.screenshot({ path: `${SHOTS}/landing-5-360.png` });
  await page.setViewportSize({ width: 1440, height: 900 });

  await page.goto("/login");
  await shot(page, "login");
  await page.goto(link);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByLabel("New organization").fill("Robotics Club, USAR");
  await page.getByRole("button", { name: "Create" }).click();
  await page.getByRole("link", { name: /Robotics Club/ }).click();
  await shot(page, "org");

  await page.getByRole("button", { name: "New event" }).click();
  await page.getByLabel("Name of the event").fill("Line Follower Night");
  const soon = new Date(Date.now() + 2 * 3600e3 - new Date().getTimezoneOffset() * 60e3).toISOString().slice(0, 16);
  await page.getByLabel("Starts").fill(soon);
  await page.getByRole("button", { name: "Create draft" }).click();
  await page.getByRole("button", { name: "Club recruitment" }).click();
  await page.getByRole("button", { name: /^Why this club/ }).click();
  await expect(page.getByRole("status").filter({ hasText: "Saved" })).toBeVisible();
  await shot(page, "builder");
  // Keyboard reorder of a question. A late resize event would cancel the drag, so let the viewport settle.
  await page.waitForTimeout(600);
  const grip = page.getByRole("button", { name: /Move Which teams/ });
  await grip.focus();
  for (const key of ["Space", "ArrowUp", "Space"]) { await page.keyboard.press(key); await page.waitForTimeout(400); }
  await expect(page.locator(".question").first()).toContainText("Which teams");

  await page.getByRole("link", { name: "Settings" }).click();
  await page.getByLabel("Venue").fill("Auditorium, Block B");
  await page.getByLabel("Shortlist before confirming").check();
  await page.getByLabel("Allow walk-ins at the door").check();
  await page.getByLabel("Ask confirmed people whether they are coming").check();
  await page.getByRole("button", { name: "Add a criterion" }).click();
  await page.getByLabel("Criterion").fill("Curiosity");
  await page.getByLabel("Hours credited").fill("2");
  await shot(page, "settings");
  await page.getByRole("button", { name: "Publish event" }).click();
  await expect(page.getByRole("link", { name: "Public page" })).toBeVisible();
  const eventURL = page.url().replace(/\/settings$/, "");
  const publicPath = (await page.getByRole("link", { name: "Public page" }).getAttribute("href"))!;

  // An attendee on a phone, no account.
  const phone = await browser.newContext({ viewport: { width: 360, height: 740 } });
  const pub = await phone.newPage();
  await pub.goto(publicPath);
  await pub.getByRole("button", { name: "Register" }).click();
  await expect(pub.getByText("Enter your name")).toBeVisible();
  await shot(pub, "public");
  await pub.setViewportSize({ width: 360, height: 740 });
  await pub.getByLabel("Your name").fill("Ravi Menon");
  await pub.getByLabel("Email", { exact: true }).fill("ravi@example.edu");
  await pub.getByLabel("Enrollment number").fill("04019011621");
  await pub.getByLabel("2nd").check();
  await pub.getByLabel("Tech").check();
  await pub.getByLabel(/Why this club/).fill("I want to build a robot that does not fall off the table.");
  await pub.getByRole("button", { name: "Register" }).click();
  await expect(pub.getByRole("heading", { name: "You are on the list" })).toBeVisible();
  const ticketLink = (await pub.getByRole("link", { name: "Open my registration" }).getAttribute("href"))!;
  for (const [name, num] of [["Meena Kumari", "04119011621"], ["Arjun Singh", "04219011621"]]) {
    const res = await page.request.post(`/api/public/events/${publicPath.slice(3)}/register`, {
      data: { name, email: `${name.split(" ")[0].toLowerCase()}@example.edu`, enrollment: num, phone: "9812345678", idempotencyKey: `e2e-key-${num}-abcdef`, answers: { year: "1st", teams: ["Design"], why: "To learn." } },
    });
    expect(res.ok()).toBeTruthy();
  }

  await page.goto(eventURL + "/responses");
  await page.getByRole("button", { name: "Ravi Menon" }).click();
  await page.getByLabel("Curiosity (out of 10)").fill("8");
  await page.getByRole("button", { name: "Save review" }).click();
  await expect(page.getByText("Review saved")).toBeVisible();
  await shot(page, "drawer");
  await page.getByRole("button", { name: "Close" }).click();
  await page.getByLabel("Select all shown").check();
  await page.getByRole("toolbar").getByRole("button", { name: "Confirmed" }).click();
  await expect(page.locator("tbody .tag.accepted")).toHaveCount(3);
  await shot(page, "responses");

  await page.getByRole("link", { name: "Messages" }).click();
  await page.getByRole("button", { name: "Preview" }).click();
  await expect(page.locator(".mail")).toContainText("/r#");
  await expect(page.getByRole("link", { name: "WhatsApp" }).first()).toHaveAttribute("href", /wa\.me\/919812345678/);
  await shot(page, "messages");

  await pub.goto(ticketLink);
  await expect(pub.getByAltText("Your ticket QR code")).toBeVisible();
  await pub.getByRole("button", { name: "Yes, I am coming" }).click();
  await shot(pub, "ticket");
  await pub.getByRole("button", { name: "Code to print or save" }).click();
  const token = ticketLink.split("#")[1];
  const mine = await (await page.request.get("/api/r", { headers: { "X-Ticket": token } })).json();

  // The gate: a real camera feed of Ravi's ticket, then the network goes away.
  const video = ".e2e/ticket.y4m";
  qrVideo(mine.ticket.fixed, video);
  const cam = await chromium.launch({ executablePath: process.env.CHROME || "/run/current-system/sw/bin/google-chrome-stable",
    args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", `--use-file-for-fake-video-capture=${video}`] });
  const ctx = await cam.newContext({ baseURL: base, viewport: { width: 360, height: 740 }, permissions: ["camera"], storageState: await page.context().storageState() });
  const gate = await ctx.newPage();
  const scanURL = eventURL.replace(/.*\/app\/o\/([^/]+)\/e\/([^/]+)$/, "/scan/$1/$2");
  await gate.goto(scanURL);
  const verdict = gate.getByRole("alertdialog");
  await expect(verdict).toContainText("Check ID", { timeout: 15000 });
  await expect(verdict).toContainText("Ravi Menon");
  await gate.screenshot({ path: `${SHOTS}/verdict-check-360.png` });
  await gate.getByRole("button", { name: "Next person" }).click();
  await expect(gate.getByText("Synced")).toBeVisible();

  await gate.evaluate(() => navigator.serviceWorker.ready);
  await ctx.setOffline(true);
  await gate.reload(); // the app shell and roster both have to come from the phone
  // The camera still sees Ravi, so the offline app recognises him from its own roster.
  await expect(verdict).toContainText("Already in", { timeout: 20000 });
  await gate.getByRole("button", { name: "Next person" }).click();
  await gate.getByRole("button", { name: "Find by name" }).click();
  await gate.getByLabel("Name or enrollment number").fill("meena");
  await gate.getByRole("button", { name: /Meena Kumari/ }).click();
  await expect(verdict).toContainText("Come in");
  await gate.screenshot({ path: `${SHOTS}/verdict-in-360.png` });
  await gate.getByRole("button", { name: "Next person" }).click();
  await gate.getByRole("button", { name: /Meena Kumari/ }).click();
  await expect(verdict).toContainText("Already in");
  await gate.getByRole("button", { name: "Next person" }).click();
  await gate.getByRole("button", { name: "Walk-in" }).click();
  await gate.getByLabel("Name").fill("Farah Ali");
  await gate.getByRole("button", { name: "Add and let in" }).click();
  await gate.getByRole("button", { name: "Next person" }).click();
  await expect(gate.getByText("Offline, 2 waiting")).toBeVisible();
  await shot(gate, "scan-offline");
  await ctx.setOffline(false);
  await expect(gate.getByText("Synced", { exact: true })).toBeVisible({ timeout: 15000 });
  await cam.close();

  await page.goto(eventURL + "/door");
  await expect(page.locator(".count b")).toHaveText("3");
  await page.waitForTimeout(2500);
  await shot(page, "door");
  await page.goto(eventURL + "/attendance");
  await expect(page.getByText("3 of 4 count")).toBeVisible();
  await page.getByRole("row", { name: /Arjun/ }).getByRole("button", { name: "Correct" }).click();
  await page.getByLabel("Reason").fill("signed the paper sheet");
  await page.getByRole("button", { name: "Save correction" }).click();
  await expect(page.getByText("4 of 4 count")).toBeVisible();
  await shot(page, "attendance");
  const xlsx = await page.request.get((await page.getByRole("link", { name: "Club hours, XLSX" }).getAttribute("href"))!);
  expect(xlsx.ok()).toBeTruthy();
  writeFileSync(".e2e/export.xlsx", await xlsx.body());

  const [, org, id] = scanURL.match(/scan\/([^/]+)\/(.+)/)!.map((x, i) => (i ? x : ""));
  await page.goto(`/print/poster/${org}/${id}`);
  await shot(page, "poster");
  await page.goto(`/print/sheet/${org}/${id}`);
  await shot(page, "sheet");
  await page.goto("/api-docs");
  await shot(page, "apidocs");
  await phone.close();
});

test("landing without motion", async ({ browser }) => {
  const ctx = await browser.newContext({ reducedMotion: "reduce", baseURL: base });
  const page = await ctx.newPage();
  await page.goto("/");
  await expect(page.locator(".stages-still li")).toHaveCount(8);
  await shot(page, "still");
  await ctx.close();
});
