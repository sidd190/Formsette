import { chromium, expect, test } from "@playwright/test";
import { writeFileSync } from "node:fs";
import QRCode from "qrcode";
import { BASE, CHROME, SHOTS, seed, setState, shot } from "./helpers";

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

test("the night: camera scan, offline gate, live door, sheet and export", async ({ page }) => {
  const s = await seed(page, "door", ["Ravi Menon", "Meena Kumari", "Arjun Singh"]);
  await setState(page, s, "accepted");
  const mine = await (await page.request.get("/api/r", { headers: { "X-Ticket": s.people[0].token } })).json();

  const video = ".e2e/ticket.y4m";
  qrVideo(mine.ticket.fixed, video);
  const cam = await chromium.launch({ executablePath: CHROME, args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", `--use-file-for-fake-video-capture=${video}`] });
  const ctx = await cam.newContext({ baseURL: BASE, viewport: { width: 360, height: 740 }, permissions: ["camera"], storageState: await page.context().storageState() });
  const gate = await ctx.newPage();
  await gate.goto(`/scan/${s.org}/${s.id}`);
  const verdict = gate.getByRole("alertdialog");
  await expect(verdict).toContainText("Check ID", { timeout: 15000 });
  await expect(verdict).toContainText("Ravi Menon");
  await gate.screenshot({ path: `${SHOTS}/verdict-check-360.png` });
  await gate.getByRole("button", { name: "ID matches, let in" }).click();
  await gate.getByRole("button", { name: "Next person" }).click();
  await expect(gate.getByText("Synced", { exact: true })).toBeVisible();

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

  await page.goto(s.app + "/door");
  await expect(page.locator(".count b")).toHaveText("3");
  await page.waitForTimeout(2500);
  await shot(page, "door");
  await page.goto(s.app + "/attendance");
  await expect(page.getByText("3 of 4 count")).toBeVisible();
  await page.getByRole("row", { name: /Arjun/ }).getByRole("button", { name: "Correct" }).click();
  await page.getByLabel("Reason").fill("signed the paper sheet");
  await page.getByRole("button", { name: "Save correction" }).click();
  await expect(page.getByText("4 of 4 count")).toBeVisible();
  await shot(page, "attendance");
  const xlsx = await page.request.get((await page.getByRole("link", { name: "Club hours, XLSX" }).getAttribute("href"))!);
  expect(xlsx.ok()).toBeTruthy();
  writeFileSync(".e2e/export.xlsx", await xlsx.body());

  for (const [path, name] of [[`/print/poster/${s.org}/${s.id}`, "poster"], [`/print/sheet/${s.org}/${s.id}`, "sheet"], ["/api-docs", "apidocs"]]) {
    await page.goto(path);
    await shot(page, name);
  }
});
