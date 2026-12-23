// The shortlist as people: each response stands in the lane of its state and walks when it changes.
import { ink } from "./lib/ink";
import { useEffect, useRef } from "react";
import { drawFigure, figure, fit, mark, reducedMotion, step, type Figure } from "./lib/crowd";
import { STATE_WORD } from "./ui";

export const LANES = ["submitted", "waitlisted", "shortlisted", "accepted", "rejected"];

type P = { id: string; name: string; state: string };

export function Lanes({ people, picked, hot, filter, onFilter }: { people: P[]; picked: Set<string>; hot: string; filter: string; onFilter: (s: string) => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const figs = useRef(new Map<string, Figure>());

  useEffect(() => {
    const canvas = ref.current!;
    let raf = 0;
    let width = Math.round(canvas.getBoundingClientRect().width);
    const start = (snap = false) => {
      cancelAnimationFrame(raf);
      const { c, w, h } = fit(canvas);
      const lane = w / LANES.length;
      const groups = LANES.map((s) => people.filter((p) => p.state === s));
      const most = Math.max(1, ...groups.map((g) => g.length));
      const size = Math.max(3.5, Math.min(14, Math.sqrt((lane * h) / most) / 3));
      const cols = Math.max(1, Math.floor((lane - 12) / (size * 2.6)));
      const list: Figure[] = [];
      const live = new Set<string>();
      groups.forEach((group, i) =>
        group.forEach((p, n) => {
          const tx = i * lane + 6 + size + (n % cols) * size * 2.6;
          const ty = size * 4.2 + Math.floor(n / cols) * size * 2.4;
          let f = figs.current.get(p.id);
          if (!f) {
            figs.current.set(p.id, (f = figure(p.id, tx, ty)));
            f.a = -Math.PI / 2;
          }
          f.tx = tx;
          f.ty = Math.min(ty, h - size);
          if (snap) { f.x = tx; f.y = f.ty; }
          f.band = p.state === "accepted" ? ink("green") : undefined;
          live.add(p.id);
          list.push(f);
        }),
      );
      for (const id of figs.current.keys()) if (!live.has(id)) figs.current.delete(id);
      const began = performance.now();
      let last = began;
      const draw = (t: number) => {
        // Settle after a moment even if shoulders are still nudging each other.
        // Thousands of figures cannot walk smoothly on a phone: place them at once.
        const done = reducedMotion() || list.length > 600 || t - began > 1400;
        if (done) for (const f of list) { f.x = f.tx; f.y = f.ty; }
        else step(list, Math.min(0.05, (t - last) / 1000), size);
        last = t;
        c.clearRect(0, 0, w, h);
        c.fillStyle = ink("ink");
        for (let i = 1; i < LANES.length; i++) c.fillRect(Math.round(i * lane), 0, 1, h);
        for (const f of list) drawFigure(c, f, size);
        for (const p of people) {
          const f = figs.current.get(p.id);
          if (!f) continue;
          if (p.id === hot) mark(c, f, size, p.name, w);
          else if (picked.has(p.id)) {
            c.strokeStyle = ink("blue");
            c.lineWidth = 2;
            c.beginPath();
            c.arc(f.x, f.y, size * 1.2, 0, 7);
            c.stroke();
          }
        }
        if (!done) raf = requestAnimationFrame(draw);
      };
      raf = requestAnimationFrame(draw);
    };
    start();
    const resize = new ResizeObserver(() => { const r = canvas.getBoundingClientRect(); if (Math.round(r.width) !== width) { width = Math.round(r.width); start(true); } });
    resize.observe(canvas);
    return () => { cancelAnimationFrame(raf); resize.disconnect(); };
  }, [people, picked, hot]);

  return (
    <div className="lanes">
      <div role="group" aria-label="Filter by state">
        {LANES.map((s) => (
          <button key={s} aria-pressed={filter === s} onClick={() => onFilter(filter === s ? "" : s)}>
            <b key={people.filter((p) => p.state === s).length} className="num">{people.filter((p) => p.state === s).length}</b> {STATE_WORD[s]}
          </button>
        ))}
      </div>
      <canvas ref={ref} aria-hidden="true" />
    </div>
  );
}
