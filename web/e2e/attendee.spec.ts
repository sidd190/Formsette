import { expect, test } from "@playwright/test";
import { seed, setState, shot } from "./helpers";

test("registration needs no mouse", async ({ page }) => {
  const s = await seed(page, "keyboard");
  await page.goto("/e/" + s.slug);
  const tabTo = async (target: ReturnType<typeof page.getByLabel>) => {
    for (let i = 0; i < 40; i++) {
      if (await target.evaluate((el) => el === document.activeElement)) return;
      await page.keyboard.press("Tab");
    }
    throw new Error("cannot be reached with Tab: " + target);
  };
  const type = async (label: string | RegExp, text: string) => {
    await tabTo(page.getByLabel(label, { exact: true }));
    await page.keyboard.type(text);
  };
  await type("Your name", "Zoya Khan");
  await type("Email", "zoya@example.edu");
  await tabTo(page.getByLabel("1st")); // a radio group is one Tab stop
  await page.keyboard.press("ArrowRight");
  await tabTo(page.getByLabel("Tech"));
  await page.keyboard.press("Space");
  await type(/Why this club/, "To learn.");
  await tabTo(page.getByRole("button", { name: "Register" }));
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "You are on the list" })).toBeVisible();
});

test("an attendee registers on a phone and gets a ticket", async ({ page, browser }) => {
  const s = await seed(page, "attendee");
  const phone = await browser.newContext({ viewport: { width: 360, height: 740 }, baseURL: "http://localhost:3302" });
  const pub = await phone.newPage(); // no account, no cookie
  await pub.goto("/e/" + s.slug);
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
  await pub.getByLabel("Resume").setInputFiles({ name: "resume.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 sample") });
  await pub.getByRole("button", { name: "Register" }).click();
  await expect(pub.getByRole("heading", { name: "You are on the list" })).toBeVisible();
  await shot(pub, "registered");
  const link = (await pub.getByRole("link", { name: "Open my registration" }).getAttribute("href"))!;

  const list = await (await page.request.get(`/api/orgs/${s.org}/events/${s.id}/responses`)).json();
  await setState(page, { ...s, people: [{ id: list.responses[0].id, token: "", name: "" }] }, "accepted");
  await pub.goto(link);
  await expect(pub.getByAltText("Your ticket QR code")).toBeVisible();
  await pub.getByRole("button", { name: "Yes, I am coming" }).click();
  await expect(pub.getByText("See you there")).toBeVisible();
  await shot(pub, "ticket");
  await phone.close();
});
