import { expect, test } from "@playwright/test";
import { BASE, SHOTS, shot } from "./helpers";

test("landing page and sign in", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "From the form to the signed sheet" })).toBeVisible();
  await page.waitForTimeout(1200);
  await shot(page, "landing-hero");
  for (let i = 0; i < 8; i++) await expect(page.locator(".step").nth(i).locator(".screen")).toBeVisible();
  for (const [width, height] of [[1440, 900], [360, 740]]) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(600);
    await page.screenshot({ path: `${SHOTS}/landing-full-${width}.png`, fullPage: true });
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/login");
  await shot(page, "login");
});

test("landing without motion", async ({ browser }) => {
  const ctx = await browser.newContext({ reducedMotion: "reduce", baseURL: BASE });
  const page = await ctx.newPage();
  await page.goto("/");
  await expect(page.locator(".step .screen")).toHaveCount(8);
  await shot(page, "still");
  await ctx.close();
});
