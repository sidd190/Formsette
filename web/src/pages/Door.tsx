// The live door: the same crowd as the front page, driven by this event's real data.
import { ink } from "../lib/ink";
import { useEffect, useRef } from "react";
import { clock, useLoad } from "../lib/api";
import { drawFigure, figure, fit, rand, reducedMotion, step, type Figure } from "../lib/crowd";
import { Gate, Empty } from "../ui";
import type { TabProps } from "./Event";

type P = { id: string; name: string; state: string; rsvp: string; inAt: number };

export default function Door({ base }: TabProps) {
  const stats = useLoad(base + "/stats", 3000);
  const d = stats.data;
  const inside = d?.crowd.filter((p: P) => p.inAt).length || 0;
  const expected = d?.crowd.filter((p: P) => p.state === "accepted").length || 0;
  const recent: P[] = (d?.crowd || []).filter((p: P) => p.inAt).sort((a: P, b: P) => b.inAt - a.inAt).slice(0, 8);
  const buckets = new Map<number, number>();
  for (const t of d?.arrivals || []) buckets.set(Math.floor(t / 600) * 600, (buckets.get(Math.floor(t / 600) * 600) || 0) + 1);
  const peak = Math.max(1, ...buckets.values());
  return (
    <Gate error={stats.error} loading={!d}>
      {d && (
        <>
          <div className="door">
            <p className="count"><b>{inside}</b> inside <span>of {expected} confirmed</span></p>
            <Crowd people={d.crowd} />
          </div>
          <p className="hint">Right of the lit doorway: inside. Left: confirmed and on the way. Faded at the edge: not confirmed.</p>
          <div className="builder">
            <div>
              <h2>Just walked in</h2>
              {recent.length === 0 ? <Empty>Nobody yet.</Empty> : <ul className="rows tight">{recent.map((p) => <li key={p.id} className="row"><b>{p.name}</b><span className="num">{clock(p.inAt)}</span></li>)}</ul>}
            </div>
            <div>
              <h2>Report</h2>
              <dl className="facts">
                {[["Registrations", d.total], ["Confirmed", d.states.accepted || 0], ["Said they are coming", d.rsvpYes], ["Arrived", d.arrivals.length], ["Walk-ins", d.walkIns], ["Counted for hours", d.counted], ["Waitlisted", d.states.waitlisted || 0], ["Cancelled", d.states.cancelled || 0]].map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
              </dl>
              {buckets.size > 0 && (
                <>
                  <h3>Arrivals every 10 minutes</h3>
                  <ul className="bars">{[...buckets].sort((a, b) => a[0] - b[0]).map(([t, n]) => <li key={t}><span>{clock(t)}</span><i style={{ width: `${(n / peak) * 100}%` }} /><b>{n}</b></li>)}</ul>
                </>
              )}
              {Object.keys(d.gates).length > 1 && <p>By gate: {Object.entries(d.gates).map(([g, n]) => `${g || "unnamed"} ${n}`).join(", ")}</p>}
              <button className="btn" onClick={() => print()}>Print report</button>
            </div>
          </div>
        </>
      )}
    </Gate>
  );
}

function Crowd({ people }: { people: P[] }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const data = useRef(people);
  data.current = people;
  useEffect(() => {
    const canvas = ref.current!;
    let view = fit(canvas), raf = 0, last = performance.now();
    const figs = new Map<string, Figure>();
    const still = reducedMotion();
    const layout = () => {
      const { w, h } = view;
      const size = Math.max(4, Math.min(20, Math.sqrt((w * h) / (data.current.length + 1)) / 3.6));
      const list = data.current.map((p) => {
        const rx = rand(p.id, 5), ry = rand(p.id, 6);
        let f = figs.get(p.id);
        const tx = p.inAt ? w * (0.56 + rx * 0.42) : p.state === "accepted" ? w * (0.1 + rx * 0.34) : w * (0.01 + rx * 0.06);
        const ty = h * (0.08 + ry * 0.84);
        if (!f) figs.set(p.id, (f = figure(p.id, tx, ty)));
        // New arrivals pass through the doorway on the way in.
        const through = p.inAt && f.x < w * 0.5;
        f.tx = through ? w * 0.52 : tx;
        f.ty = through ? h * 0.5 : ty;
        f.faded = p.state !== "accepted" && !p.inAt;
        f.band = p.inAt ? ink("green") : p.rsvp === "yes" ? ink("amber") : undefined;
        return f;
      });
      return { list, size };
    };
    const draw = (t: number) => {
      const { c, w, h } = view;
      const { list, size } = layout();
      if (still) for (const f of list) { f.x = f.tx; f.y = f.ty; if (f.tx === w * 0.52) f.x = w * 0.75; }
      else step(list, Math.min(0.05, (t - last) / 1000), size);
      last = t;
      c.clearRect(0, 0, w, h);
      c.fillStyle = ink("brand");
      c.fillRect(w * 0.54, 0, w * 0.46, h); // the hall
      c.fillStyle = "#ffffff";
      c.fillRect(w * 0.515, h * 0.36, w * 0.012, h * 0.28); // tube light over the door
      c.fillStyle = ink("ink");
      c.fillRect(w * 0.52, 0, 3, h * 0.36);
      c.fillRect(w * 0.52, h * 0.64, 3, h * 0.36);
      for (const f of list) drawFigure(c, f, size);
      raf = requestAnimationFrame(draw);
    };
    // A new size means new places; walking there from off screen would look empty.
    const resize = new ResizeObserver(() => { view = fit(canvas); figs.clear(); });
    resize.observe(canvas);
    raf = requestAnimationFrame(draw);
    return () => { cancelAnimationFrame(raf); resize.disconnect(); };
  }, []);
  return <canvas ref={ref} className="crowd" role="img" aria-label={`${people.filter((p) => p.inAt).length} people inside, ${people.filter((p) => !p.inAt).length} outside`} />;
}
