import { describe, expect, it } from "vitest";
import { applyLocal, readTicket, type GateEvent, type Person } from "./gate";
import { ticketCode } from "./ticket";

const ev: GateEvent = { id: "EV", title: "", venue: "", startsAt: 0, walkIns: true, ticketMode: "rotating", checkout: false };
const ravi: Person = { id: "REG", name: "Ravi", enrollment: "", state: "accepted", rsvp: "", secret: "s3cret", inAt: 0, outAt: 0, gate: "" };

describe("tickets", () => {
  it("matches the Go signer", async () => {
    expect(await ticketCode("s3cret", "EV", "REG", 7)).toBe("F1.EV.REG.7.RNgZlEqYc4vj7DqZ");
  });
  it("judges like the server", async () => {
    const now = 3000;
    const at = async (step: number, e = ev) => readTicket(await ticketCode("s3cret", "EV", "REG", step), e, [ravi], now);
    expect((await at(100)).person?.name).toBe("Ravi");
    expect((await at(90)).problem?.title).toBe("Old code");
    expect((await at(0)).idCheck).toBe(true);
    expect((await readTicket("F1.EV.REG.100.forged", ev, [ravi], now)).problem?.title).toBe("Bad ticket");
    expect((await readTicket("F1.X.REG.100.a", ev, [ravi], now)).problem?.title).toBe("Wrong event");
    expect((await readTicket("hello", ev, [ravi], now)).problem?.title).toBe("Not a ticket");
  });
  it("keeps the first arrival and can undo", () => {
    let p = applyLocal([ravi], { id: "1", kind: "in", reg: "REG", at: 10 }, "A");
    p = applyLocal(p, { id: "2", kind: "in", reg: "REG", at: 20 }, "B");
    expect([p[0].inAt, p[0].gate]).toEqual([10, "A"]);
    expect(applyLocal(p, { id: "3", kind: "undo", reg: "REG", at: 30 }, "A")[0].inAt).toBe(0);
  });
});
