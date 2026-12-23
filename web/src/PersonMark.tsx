import { figure } from "./lib/crowd";

/** One response seen from above, in the same colours it wears in every crowd. */
export function PersonMark({ id, band }: { id: string; band?: string }) {
  const f = figure(id, 0, 0);
  return (
    <svg className="person" viewBox="-12 -12 24 24" width="24" height="24" aria-hidden="true">
      <ellipse cx="2.5" cy="3" rx="8" ry="6" fill="rgba(0,0,0,.22)" />
      <ellipse rx="10" ry="5.5" fill={f.shirt} stroke="#141a22" strokeWidth="1" />
      {band && <rect x="6.5" y="-1.5" width="3.5" height="4" fill={band} />}
      <circle cy="-.5" r="4.6" fill={f.hair} />
    </svg>
  );
}
