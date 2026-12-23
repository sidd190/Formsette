// Load: 500 registrations, then 500 check-ins over 10 minutes and 100 more at once.
import { check } from "k6";
import crypto from "k6/crypto";
import encoding from "k6/encoding";
import exec from "k6/execution";
import http from "k6/http";

const BASE = __ENV.BASE, COOKIE = __ENV.COOKIE;
const auth = { headers: { "Content-Type": "application/json", Cookie: COOKIE } };
const WINDOW = __ENV.WINDOW || "10m";
const PACED = 500, BURST = 100;

export const options = {
  setupTimeout: "3m",
  scenarios: {
    paced: { executor: "constant-arrival-rate", rate: PACED, timeUnit: WINDOW, duration: WINDOW, preAllocatedVUs: 20, maxVUs: 100, exec: "scan" },
    burst: { executor: "per-vu-iterations", vus: BURST, iterations: 1, startTime: __ENV.BURST_AT || "5m", exec: "rush" },
  },
  thresholds: {
    "http_req_duration{kind:register}": ["p(95)<1000"],
    "http_req_duration{kind:paced}": ["p(95)<500"],
    "http_req_duration{kind:burst}": ["p(95)<500"],
    checks: ["rate==1"],
  },
  summaryTrendStats: ["avg", "med", "p(95)", "p(99)", "max"],
};

export function setup() {
  const post = (path, body) => http.post(BASE + path, JSON.stringify(body), auth).json();
  const org = post("/api/orgs", { name: "Load" }).id;
  const events = `/api/orgs/${org}/events`;
  const id = post(events, { title: "Load" }).id;
  const p = `${events}/${id}`;
  http.put(BASE + p, JSON.stringify({ title: "Load", status: "published", startsAt: Math.floor(Date.now() / 1000) + 600 }), auth);
  const slug = http.get(BASE + p, auth).json().slug;
  // 600 form submits, 20 at a time.
  const people = [];
  for (let i = 0; i < PACED + BURST; i += 20) {
    const batch = [];
    for (let j = i; j < i + 20; j++)
      batch.push(["POST", `${BASE}/api/public/events/${slug}/register`,
        JSON.stringify({ name: `Person ${j}`, email: `p${j}@load.test`, enrollment: `E${j}`, idempotencyKey: `load-key-${j}-0123456789` }),
        { headers: { "Content-Type": "application/json" }, tags: { kind: "register" } }]);
    for (const r of http.batch(batch)) {
      check(r, { registered: (x) => x.status === 200 });
      people.push(r.json().id);
    }
  }
  const roster = http.get(BASE + p + "/checkin/roster", auth).json().people;
  const secrets = {};
  for (const r of roster) secrets[r.id] = r.secret;
  return { p, id, people, secrets };
}

function checkIn(data, n, kind) {
  const reg = data.people[n];
  const body = `${data.id}.${reg}.${Math.floor(Date.now() / 30000)}`;
  const sig = encoding.b64encode(crypto.hmac("sha256", data.secrets[reg], body, "binary"), "rawurl").slice(0, 16);
  const op = { id: `load-op-${kind}-${n}-0123456789`, kind: "in", code: `F1.${body}.${sig}`, at: Math.floor(Date.now() / 1000) };
  const res = http.post(BASE + data.p + "/checkin/sync", JSON.stringify({ gate: "A", ops: [op] }), { headers: auth.headers, tags: { kind } });
  check(res, { "checked in": (r) => r.status === 200 && r.json().results[0].result === "ok" });
}

export function scan(data) {
  const n = exec.scenario.iterationInTest;
  if (n < PACED) checkIn(data, n, "paced");
}
export function rush(data) {
  checkIn(data, PACED + exec.scenario.iterationInTest, "burst"); // iteration numbers are unique, VU ids are shared with other scenarios
}

export function teardown(data) {
  const s = http.get(BASE + data.p + "/stats", auth).json();
  console.log(`arrived ${s.arrivals.length} of ${s.total}`);
  check(s, { "one record per person": (x) => x.arrivals.length === PACED + BURST });
}
