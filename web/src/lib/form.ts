export type Cond = { field: string; op: "eq" | "neq" | "has" | "filled"; value?: string };
export type FieldT = { id: string; type: string; label: string; help?: string; required?: boolean; identifying?: boolean; options?: string[]; min?: number; max?: number; pattern?: string; showIf?: Cond };
export type Section = { id: string; title: string; description?: string; showIf?: Cond; fields: FieldT[] };
export type Form = { sections: Section[] };
export type Answers = Record<string, any>;

export const TYPES: [string, string][] = [
  ["short", "Short answer"], ["long", "Paragraph"], ["choice", "Pick one"], ["multi", "Pick several"], ["dropdown", "Dropdown"],
  ["number", "Number"], ["scale", "Scale"], ["date", "Date"], ["time", "Time"], ["url", "Link"], ["file", "File upload"], ["consent", "Consent tick"],
];

const values = (v: any): string[] =>
  Array.isArray(v) ? v.flatMap(values) : v === true ? ["yes"] : v === undefined || v === null || v === false ? [] : String(v).trim() ? [String(v).trim()] : [];

export function holds(c: Cond | undefined, answers: Answers): boolean {
  if (!c) return true;
  const v = values(answers[c.field]);
  if (c.op === "filled") return v.length > 0;
  if (c.op === "neq") return !v.includes(c.value ?? "");
  return v.includes(c.value ?? "");
}

/** Sections and fields to show. Answers to hidden questions do not count towards later conditions. */
export function visible(form: Form, answers: Answers): Section[] {
  const seen: Answers = {};
  const out: Section[] = [];
  for (const s of form.sections) {
    if (!holds(s.showIf, seen)) continue;
    const fields = s.fields.filter((f) => {
      const show = holds(f.showIf, seen);
      if (show) seen[f.id] = answers[f.id];
      return show;
    });
    out.push({ ...s, fields });
  }
  return out;
}

export const answerText = (v: any) => values(v).join(", ");
