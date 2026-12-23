import { figure } from "./lib/crowd";

/** One response, in the same colours it wears in every crowd. */
export function PersonMark({ id, band }: { id: string; band?: string }) {
  const f = figure(id, 0, 0);
  return (
    <svg className="person" viewBox="-12 -12 24 24" width="28" height="28" stroke="var(--ink)" aria-hidden="true">
      <path d="M-9.5 11C-9.5-1.5 9.5-1.5 9.5 11z" fill={f.shirt} />
      {band && <path d="M3.5 6h5.4v3.4H3.5z" fill={band} stroke="none" />}
      <circle cy="-4.6" r="5.2" fill={f.skin} />
      <path d="M-5.4-4.8a5.4 5.4 0 0 1 10.8 0z" fill={f.hair} stroke="none" />
    </svg>
  );
}
