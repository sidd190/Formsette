import type { ReactNode } from "react";
import type { Verdict as V } from "./lib/gate";

const SHAPES = { in: <circle cx="50" cy="50" r="46" />, check: <path d="M50 4 98 92H2Z" />, stop: <rect x="8" y="8" width="84" height="84" /> };
const MARKS = { in: "M28 52l15 15 30-33", check: "M50 34v28M50 74v4", stop: "M32 32l36 36M68 32L32 68" };

/** The gate's answer: colour, shape and words. The landing page shows this same component. */
export function VerdictFace({ kind, title, detail, children }: { kind: V["kind"]; title: string; detail: ReactNode; children?: ReactNode }) {
  return (
    <>
      <svg viewBox="0 0 100 100" aria-hidden="true">{SHAPES[kind]}<path className="tick" d={MARKS[kind]} /></svg>
      <h1>{title}</h1>
      <p id="vd">{detail}</p>
      {children}
    </>
  );
}
