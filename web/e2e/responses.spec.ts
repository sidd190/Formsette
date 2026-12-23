import { expect, test } from "@playwright/test";
import { seed, shot } from "./helpers";

test("an organizer scores, confirms and writes to people", async ({ page }) => {
  const s = await seed(page, "review", ["Ravi Menon", "Meena Kumari", "Arjun Singh"]);
  await page.goto(s.app + "/responses");
  await page.getByRole("button", { name: "Ravi Menon" }).click();
  await page.getByLabel("Curiosity (out of 10)").fill("8");
  await page.getByRole("button", { name: "Save review" }).click();
  await expect(page.getByText("Review saved")).toBeVisible();
  await shot(page, "drawer");
  await page.getByRole("button", { name: "Close" }).click();

  const lane = (name: string) => page.locator(".lanes button", { hasText: name }).locator("b");
  await expect(lane("In the list")).toHaveText("3");
  await page.getByLabel("Select Ravi Menon").check();
  await page.getByRole("toolbar").getByRole("button", { name: "Shortlisted" }).click();
  await expect(lane("Shortlisted")).toHaveText("1");
  await page.getByLabel("Select all matching").check();
  await page.getByRole("toolbar").getByRole("button", { name: "Confirmed" }).click();
  await expect(lane("Confirmed")).toHaveText("3");
  await expect(page.locator("tbody .tag.accepted")).toHaveCount(3);
  await page.getByRole("button", { name: "Meena Kumari" }).hover(); // circles her figure in the lanes
  await page.waitForTimeout(1600);
  await page.screenshot({ path: ".e2e/shots/lanes-1440.png" });
  await page.locator(".lanes button", { hasText: "Waitlist" }).click();
  await expect(page.getByText("Nothing matches these filters.")).toBeVisible();
  await page.locator(".lanes button", { hasText: "Waitlist" }).click();
  await shot(page, "responses");

  await page.getByRole("link", { name: "Messages" }).click();
  await page.getByRole("button", { name: "Preview" }).click();
  await expect(page.locator(".preview .mail")).toContainText("/r#");
  await expect(page.getByRole("link", { name: "WhatsApp" }).first()).toHaveAttribute("href", /wa\.me\/919812345678/);
  await shot(page, "messages");
});
