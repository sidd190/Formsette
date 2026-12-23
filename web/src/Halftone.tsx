import { useEffect, useRef } from "react";

/** Printed-dot backdrops, one per step. Each returns how much ink falls at a point, 0 to 1. */
const PRINTS: [string, (u: number, v: number) => number][] = [
  ["#e2558f", (u, v) => Math.max(petal(u, v, 0.1, 0.25, 6, 0.42), petal(u, v, 0.95, 0.8, 8, 0.5))],
  ["#2f6fe0", (u, v) => Math.max(0, 0.9 - Math.abs(v - 0.7 - 0.13 * Math.sin(u * 9)) * 3.2, 0.7 - Math.abs(v - 0.2 - 0.08 * Math.sin(u * 7 + 2)) * 5)],
  ["#0f9a63", (u, v) => Math.max(0, 0.85 - Math.abs(((u + v) * 3.2) % 1 - 0.5) * 2.4) * (0.4 + u * 0.8)],
  ["#f0702a", (u, v) => { const d = Math.hypot((u - 0.5) * 1.5, v - 1.05); return d < 0.5 ? 1 : Math.max(0, 0.75 - Math.abs(((d * 9) % 1) - 0.5) * 1.6) * (1.4 - d); }],
  ["#7a53d8", (u, v) => Math.max(0, 0.95 - Math.hypot((u - 0.15) * 1.4, v - 0.85) * 1.6, 0.95 - Math.hypot((u - 0.9) * 1.4, v - 0.1) * 1.8)],
  ["#0f9a63", (u, v) => Math.max(0, 1 - Math.abs(Math.hypot((u - 0.5) * 1.5, v - 0.5) - 0.62) * 4)],
  ["#2f6fe0", (u, v) => (Math.sin(u * 26) * Math.sin(v * 19) > 0 ? 0.62 : 0.12)],
  ["#e2558f", (u, v) => Math.max(0, 0.85 - Math.abs(((v * 6) % 1) - 0.5) * 2.2) * (1 - u * 0.55)],
];
function petal(u: number, v: number, cx: number, cy: number, n: number, s: number) {
  const x = (u - cx) * 1.4, y = v - cy;
  return Math.max(0, 1 - Math.hypot(x, y) / s / (0.6 + 0.4 * Math.abs(Math.cos((Math.atan2(y, x) * n) / 2))));
}

export function Halftone({ print }: { print: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const el = ref.current!, c = el.getContext("2d")!, [ink, amount] = PRINTS[print];
    el.width = 960;
    el.height = 640;
    c.fillStyle = ink;
    for (let y = 8; y < 640; y += 15) for (let x = 8; x < 960; x += 15) {
      const r = amount(x / 960, y / 640) * 8.4;
      if (r > 0.6) { c.beginPath(); c.arc(x, y, r, 0, 7); c.fill(); }
    }
  }, [print]);
  return <canvas ref={ref} className="halftone" aria-hidden="true" />;
}
