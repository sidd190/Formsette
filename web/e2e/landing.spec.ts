import { expect, test } from "@playwright/test";
import { BASE, SHOTS, shot } from "./helpers";

test("landing page and sign in", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "From the form to the signed sheet" })).toBeVisible();
  await page.waitForTimeout(1200);
  await shot(page, "landing-hero");
  const to = (i: number) => page.evaluate((i) => window.scrollTo(0, document.querySelectorAll<HTMLElement>(".step")[i].getBoundingClientRect().top + scrollY), i);
  for (let i = 0; i < 8; i++) {
    await to(i);
    await page.waitForTimeout(2200);
    await expect(page.locator(".step").nth(i).locator(".screen")).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/landing-${i}.png` });
  }
  await page.locator("#run").scrollIntoViewIfNeeded();
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${SHOTS}/landing-run.png` });
  await page.setViewportSize({ width: 360, height: 740 });
  await to(5);
  await page.waitForTimeout(2600);
  await page.screenshot({ path: `${SHOTS}/landing-5-360.png` });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/login");
  await shot(page, "login");
});

test("landing without motion", async ({ browser }) => {
  const ctx = await browser.newContext({ reducedMotion: "reduce", baseURL: BASE });
  const page = await ctx.newPage();
  await page.goto("/");
  await expect(page.locator(".stages-still li")).toHaveCount(8);
  await shot(page, "still");
  await ctx.close();
});
