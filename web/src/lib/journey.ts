// Where each figure stands at each step of one event evening.
import { figure, rand, type Figure } from "./crowd";

export const STAGES: [string, string][] = [
  ["They fill your form", "Questions that appear only when needed, file uploads, a deadline, a seat limit and a waitlist. No account to make."],
  ["You sort the pile", "Likely duplicates are flagged. Reviewers score against your rubric, blind if you like. Shortlist in bulk."],
  ["They hear back", "Mail goes through a queue that retries, so a mail server having a bad day loses nothing. WhatsApp opens from your own phone."],
  ["They say they are coming", "One button on their own link. You know the headcount before you order the samosas."],
  ["The queue forms", "Each ticket is a signed code that changes every 30 seconds. A forwarded screenshot goes stale."],
  ["The door", "The scanner keeps the list on the phone and works with no signal. Two gates sort out the overlap later."],
  ["The hall fills", "Walk-ins get added at the gate. The live view shows who is in while the chairs fill."],
  ["The sheet is done", "Attendance by your rule, corrections with a reason, XLSX in your columns, and a sheet for the faculty to sign."],
];

export const COUNT = 160;
export const YOU = 57;

export function crowd(w: number, h: number): Figure[] {
  return Array.from({ length: COUNT }, (_, i) => {
    const id = "p" + i;
    const f = figure(id, rand(id, 7) * w, rand(id, 8) * h);
    if (i === YOU) Object.assign(f, { shirt: "#ffcf00", you: true });
    return f;
  });
}

const chosen = (i: number) => i === YOU || rand("p" + i, 9) < 0.7;
export const coming = (i: number) => i === YOU || (chosen(i) && rand("p" + i, 10) < 0.85);

/** The figure size that lets the crowd fit the stage. */
export const figureSize = (w: number, h: number) => Math.max(4.5, Math.min(12, Math.sqrt(w * h) / 68));

/** Point figures at their places for a stage. The text sits low and left, so the crowd keeps high and right. */
export function arrange(list: Figure[], stage: number, w: number, h: number, t: number) {
  const narrow = w < 700;
  const box = narrow ? { x: w * 0.04, y: h * 0.1, w: w * 0.92, h: h * 0.46 } : { x: w * 0.36, y: h * 0.12, w: w * 0.6, h: h * 0.72 };
  const size = figureSize(w, h);
  const at = (f: Figure, x: number, y: number) => { f.tx = box.x + x * box.w; f.ty = box.y + y * box.h; };
  const grid = (f: Figure, n: number, cols: number, x0: number, y0: number, x1: number, y1: number) =>
    at(f, x0 + ((n % cols) / Math.max(1, cols - 1)) * (x1 - x0), y0 + (Math.floor(n / cols) / Math.max(1, Math.ceil(COUNT / cols) - 1)) * (y1 - y0));
  let line = 0;
  list.forEach((f, i) => {
    const id = "p" + i, a = rand(id, 11), b = rand(id, 12);
    f.faded = false;
    f.band = undefined;
    const drift = Math.sin(t * 0.4 + a * 20) * 0.02;
    if (stage === 0) at(f, a + drift, b + Math.cos(t * 0.3 + b * 20) * 0.02);
    else if (stage === 1 || stage === 2) {
      f.faded = !chosen(i);
      if (chosen(i)) at(f, 0.36 + a * 0.62, b); else at(f, a * 0.2, b);
    } else if (stage === 3) {
      f.faded = !coming(i);
      f.band = coming(i) ? "#ffcf00" : undefined;
      if (coming(i)) at(f, 0.25 + a * 0.7 + drift * 0.5, 0.08 + b * 0.84); else at(f, a * 0.1, b);
    } else if (stage === 4 || stage === 5) {
      if (!coming(i)) { f.faded = true; return at(f, -0.8, b); }
      const n = line++;
      const through = stage === 5 ? Math.floor(COUNT * 0.3) : 0;
      if (n < through) { f.band = "#12a866"; return at(f, 0.74 + a * 0.24, 0.1 + b * 0.8); }
      // A queue that snakes back from the door.
      const k = n - through, per = 22, row = Math.floor(k / per), col = k % per;
      f.band = "#ffcf00";
      at(f, row % 2 ? 0.05 + (col / per) * 0.6 : 0.65 - (col / per) * 0.6, 0.5 + (row % 2 ? 1 : -1) * Math.ceil(row / 2) * 0.13 + (b - 0.5) * 0.025);
      if (row === 0 && col === 0) at(f, 0.68, 0.5);
    } else if (stage === 6) {
      f.faded = !coming(i);
      f.band = coming(i) ? "#12a866" : undefined;
      if (coming(i)) grid(f, line++, narrow ? 14 : 18, 0.06, 0.04, 0.96, 1.05); else at(f, -0.8, b);
    } else {
      if (!coming(i)) { f.faded = true; return at(f, 1.3, b); }
      f.band = "#12a866";
      const n = line++;
      // "You" take a row of the sheet; everyone else stacks into the other rows.
      at(f, 0.08 + (n % 14) * 0.064, 0.08 + Math.floor(n / 14) * 0.095);
    }
  });
  return { box, size };
}
