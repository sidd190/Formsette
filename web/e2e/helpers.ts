import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { TEMPLATES } from "../src/lib/templates";

export const BASE = "http://localhost:3302";
export const SHOTS = process.env.SHOTS || ".e2e/shots";
export const CHROME = process.env.CHROME || "/run/current-system/sw/bin/google-chrome-stable";

export async function shot(page: Page, name: string, axe = true) {
  await page.waitForTimeout(350);
  for (const [w, h] of [[1440, 900], [360, 740]]) {
    await page.setViewportSize({ width: w, height: h });
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${SHOTS}/${name}-${w}.png`, fullPage: !/scan|landing|verdict/.test(name) });
    const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect.soft(over, `${name} scrolls sideways at ${w}`).toBeLessThanOrEqual(0);
    if (axe) {
      const res = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
      expect.soft(res.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).slice(0, 4).join(" | ")}`), `${name} at ${w}`).toEqual([]);
    }
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.waitForTimeout(400); // a late resize event would cancel a keyboard drag
}

export const signInLink = (email: string) =>
  execFileSync(".e2e/formsette", ["admin", email], { env: { ...process.env, FORMSETTE_DB: ".e2e/db", FORMSETTE_BASE_URL: BASE } }).toString().trim();

async function ok(res: import("@playwright/test").APIResponse) {
  expect(res.ok(), `${res.url()} ${await res.text()}`).toBeTruthy();
  return res.json();
}

export type Seed = { org: string; id: string; slug: string; app: string; people: { id: string; token: string; name: string }[] };

/** A signed-in organizer with one published event and `names` registered for it. */
export async function seed(page: Page, tag: string, names: string[] = []): Promise<Seed> {
  const api = page.request;
  await ok(await api.post("/api/auth/use", { data: { token: signInLink(`${tag}@example.edu`).split("#")[1] } }));
  const org = (await ok(await api.post("/api/orgs", { data: { name: "Robotics Club, USAR" } }))).id;
  const events = `/api/orgs/${org}/events`;
  const id = (await ok(await api.post(events, { data: { title: "Line Follower Night" } }))).id;
  await ok(await api.put(`${events}/${id}/draft`, { data: TEMPLATES[0].form }));
  await ok(await api.put(`${events}/${id}`, {
    data: {
      title: "Line Follower Night", venue: "Auditorium, Block B", status: "published", startsAt: Math.floor(Date.now() / 1000) + 7200,
      settings: { shortlisting: true, walkIns: true, rsvp: true, rubric: [{ name: "Curiosity", max: 10 }], attendance: { hours: 2 } },
    },
  }));
  const slug = (await ok(await api.get(`${events}/${id}`))).slug;
  const people = [];
  for (const [i, name] of names.entries()) {
    const res = await ok(await api.post(`/api/public/events/${slug}/register`, {
      data: { name, email: `${name.split(" ")[0].toLowerCase()}@example.edu`, enrollment: `0${i + 4}019011621`, phone: "9812345678", idempotencyKey: randomUUID(), answers: { year: "1st", teams: ["Design"], why: "To learn." } },
    }));
    people.push({ id: res.id, token: res.token, name });
  }
  return { org, id, slug, app: `/app/o/${org}/e/${id}`, people };
}

export const setState = async (page: Page, s: Seed, state: string) =>
  ok(await page.request.post(`/api/orgs/${s.org}/events/${s.id}/states`, { data: { ids: s.people.map((p) => p.id), state } }));
