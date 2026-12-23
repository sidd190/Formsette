import { expect, test } from "@playwright/test";
import { shot, signInLink } from "./helpers";

test("an organizer signs in, builds a form and publishes", async ({ page }) => {
  await page.goto("/login"); // the mailed link then differs only by its fragment
  await page.goto(signInLink("builder@example.edu"));
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByLabel("New organization").fill("Robotics Club, USAR");
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page.locator(".toast")).toBeVisible();
  await expect(page.locator(".toast")).toBeHidden({ timeout: 7000 });
  await page.getByRole("link", { name: /Robotics Club/ }).click();
  await shot(page, "org");

  await page.getByRole("button", { name: "New event" }).click();
  await page.getByLabel("Name of the event").fill("Line Follower Night");
  await page.getByLabel("Starts").fill("2027-01-08T18:00");
  await page.getByRole("button", { name: "Create draft" }).click();
  await page.getByRole("button", { name: "Club recruitment" }).click();
  await page.getByRole("button", { name: /^Why this club/ }).click();
  await expect(page.getByRole("status").filter({ hasText: "Draft saved" })).toBeVisible();
  await shot(page, "builder");

  // A failed save says so and can be retried.
  await page.route("**/draft", (r) => r.abort());
  await page.getByLabel("Help text").fill("Two lines are enough.");
  await expect(page.getByRole("status").filter({ hasText: "Not saved" })).toBeVisible();
  await page.unroute("**/draft");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Draft saved" })).toBeVisible();

  // Keyboard reorder of a question.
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
});
