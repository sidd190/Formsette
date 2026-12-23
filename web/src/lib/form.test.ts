import { expect, it } from "vitest";
import { visible, type Form } from "./form";

it("hides follow-ups until the condition holds, like the server", () => {
  const form: Form = { sections: [
    { id: "a", title: "", fields: [{ id: "team", type: "choice", label: "" }, { id: "name", type: "short", label: "", showIf: { field: "team", op: "eq", value: "yes" } }] },
    { id: "b", title: "", showIf: { field: "name", op: "filled" }, fields: [] },
  ] };
  expect(visible(form, { team: "no", name: "x" }).map((s) => s.id)).toEqual(["a"]);
  expect(visible(form, { team: "yes", name: "x" }).map((s) => s.id)).toEqual(["a", "b"]);
});
