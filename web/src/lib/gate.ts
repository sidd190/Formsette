// The door scanner's local state: a roster, a queue of things done, and the rules to judge a scan offline.
import { STEP, ticketCode } from "./ticket";

export type Person = { id: string; name: string; enrollment: string; state: string; rsvp: string; secret?: string; inAt: number; outAt: number; gate: string };
export type GateEvent = { id: string; title: string; venue: string; startsAt: number; walkIns: boolean; ticketMode: string; checkout: boolean };
export type Op = { id: string; kind: "in" | "out" | "undo" | "walkin"; reg: string; code?: string; at: number; reason?: string; name?: string; email?: string; enrollment?: string; phone?: string };
// `ask` is a check-in waiting for the volunteer to confirm who `who` is.
export type Verdict = { kind: "in" | "check" | "stop"; title: string; detail: string; reg?: string; ask?: Omit<Op, "id" | "at">; who?: string };

/** Judge a scanned code against the roster. Returns the person when the ticket is genuine. */
export async function readTicket(code: string, ev: GateEvent, people: Person[], now: number): Promise<{ person?: Person; idCheck: boolean; problem?: Verdict }> {
  const stop = (title: string, detail: string) => ({ idCheck: false, problem: { kind: "stop" as const, title, detail } });
  const parts = code.split(".");
  if (parts.length !== 5 || parts[0] !== "F1") return stop("Not a ticket", "This QR code is something else.");
  const [, event, reg, stepText] = parts;
  if (event !== ev.id) return stop("Wrong event", "This ticket is for a different event.");
  const person = people.find((p) => p.id === reg);
  if (!person) return stop("Not on the list", "Search by name, or sync if they registered just now.");
  if (person.state !== "accepted" || !person.secret) return stop("Not selected", `${person.name} is ${person.state}.`);
  const step = Number(stepText);
  if (!Number.isInteger(step) || (await ticketCode(person.secret, event, reg, step)) !== code) return stop("Bad ticket", "The signature does not match.");
  if (ev.ticketMode !== "rotating") return { person, idCheck: false };
  if (step === 0) return { person, idCheck: true };
  if (Math.abs(Math.floor(now / STEP) - step) > 2) return stop("Old code", `Ask ${person.name} to open the ticket live, or check their ID and mark them by name.`);
  return { person, idCheck: false };
}

/** Apply a queued operation to the local roster so the screen is right before the server hears of it. */
export function applyLocal(people: Person[], op: Op, gate: string): Person[] {
  if (op.kind === "walkin") {
    if (people.some((p) => p.id === op.id)) return people;
    return [...people, { id: op.id, name: op.name || "", enrollment: op.enrollment || "", state: "accepted", rsvp: "", inAt: op.at, outAt: 0, gate }];
  }
  return people.map((p) => {
    if (p.id !== op.reg) return p;
    if (op.kind === "in") return p.inAt ? p : { ...p, inAt: op.at, gate };
    if (op.kind === "out") return { ...p, outAt: op.at };
    return { ...p, inAt: 0, outAt: 0, gate: "" };
  });
}

export function newOpID(): string {
  const b = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
}
