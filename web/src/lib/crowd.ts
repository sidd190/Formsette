import { ink } from "./ink";

// The crowd: every figure is one response.
export type Figure = {
  id: string; x: number; y: number; tx: number; ty: number; a: number;
  shirt: string; hair: string; skin: string; band?: string; label?: string; you?: boolean; faded?: boolean; phase: number; speed: number;
};

const SHIRTS = ["#e0301e", "#ffc93c", "#3552ff", "#12a866", "#ff7a1a", "#e9eef2", "#00a3c4", "#d6336c", "#8a9a5b", "#40506a"];
const HAIR = ["#1d130d", "#2b1b12", "#0e0c0b", "#3a2416"];
const SKIN = ["#8a5636", "#a9714b", "#6b3f27", "#c58c63"];

const hash = (s: string) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
};
export const rand = (id: string, n: number) => (hash(id + ":" + n) % 1000) / 1000;

export function figure(id: string, x: number, y: number): Figure {
  const h = hash(id);
  return { id, x, y, tx: x, ty: y, a: rand(id, 3) * Math.PI * 2, shirt: SHIRTS[h % SHIRTS.length], hair: HAIR[(h >>> 8) % HAIR.length], skin: SKIN[(h >>> 12) % SKIN.length], phase: rand(id, 1) * 6, speed: 0.75 + rand(id, 2) * 0.6 };
}

/** Walk every figure towards its target, keeping shoulders from overlapping. */
export function step(list: Figure[], dt: number, size: number) {
  const gap = size * 1.5;
  const grid = new Map<string, Figure[]>();
  for (const f of list) {
    const key = `${Math.floor(f.x / gap)},${Math.floor(f.y / gap)}`;
    (grid.get(key) || grid.set(key, []).get(key)!).push(f);
  }
  for (const f of list) {
    const dx = f.tx - f.x, dy = f.ty - f.y;
    const d = Math.hypot(dx, dy);
    const v = Math.min(d, dt * f.speed * Math.max(size * 3, d * 1.8));
    if (d > 0.5) {
      f.x += (dx / d) * v;
      f.y += (dy / d) * v;
      f.a = Math.atan2(dy, dx);
      f.phase += v / size;
    }
    if (d < size) continue;
    const cx = Math.floor(f.x / gap), cy = Math.floor(f.y / gap);
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++)
        for (const o of grid.get(`${cx + i},${cy + j}`) || []) {
          const ox = f.x - o.x, oy = f.y - o.y, od = Math.hypot(ox, oy);
          if (o !== f && od > 0 && od < gap) {
            f.x += (ox / od) * (gap - od) * 0.12;
            f.y += (oy / od) * (gap - od) * 0.12;
          }
        }
  }
}

export function drawFigure(c: CanvasRenderingContext2D, f: Figure, size: number) {
  const moving = Math.hypot(f.tx - f.x, f.ty - f.y) > 2;
  const alpha = c.globalAlpha;
  c.save();
  c.globalAlpha = alpha * (f.faded ? 0.3 : 1);
  c.translate(f.x, f.y - (moving ? Math.abs(Math.sin(f.phase * 3)) * size * 0.22 : 0));
  c.lineWidth = Math.max(0.8, size * 0.09);
  c.strokeStyle = ink("ink");
  c.fillStyle = f.shirt;
  c.beginPath(); // shoulders
  c.moveTo(-size * 0.8, size * 0.95);
  c.bezierCurveTo(-size * 0.8, -size * 0.1, size * 0.8, -size * 0.1, size * 0.8, size * 0.95);
  c.closePath();
  c.fill();
  c.stroke();
  if (f.band) {
    c.fillStyle = f.band; // wristband
    c.fillRect(size * 0.3, size * 0.5, size * 0.46, size * 0.28);
  }
  c.fillStyle = f.skin;
  c.beginPath();
  c.arc(0, -size * 0.38, size * 0.44, 0, 7);
  c.fill();
  c.stroke();
  c.fillStyle = f.hair;
  c.beginPath();
  c.arc(0, -size * 0.42, size * 0.46, Math.PI, 0);
  c.fill();
  c.restore();
}

/** Size the canvas to its box at device resolution. */
export function fit(canvas: HTMLCanvasElement) {
  const r = canvas.getBoundingClientRect();
  const k = Math.min(devicePixelRatio || 1, 2);
  canvas.width = Math.round(r.width * k);
  canvas.height = Math.round(r.height * k);
  const c = canvas.getContext("2d")!;
  c.setTransform(k, 0, 0, k, 0, 0);
  return { c, w: r.width, h: r.height };
}

export const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Marker-pen circle and name, the way a volunteer would mark one person on a printout. */
export function mark(c: CanvasRenderingContext2D, f: Figure, size: number, text: string, width: number) {
  c.save();
  c.strokeStyle = ink("blue");
  c.lineWidth = 2.5;
  c.beginPath();
  for (let i = 0; i <= 44; i++) {
    const t = (i / 40) * Math.PI * 2 - 1.2;
    const r = size * (1.7 + 0.12 * Math.sin(i * 0.7));
    const x = f.x + Math.cos(t) * r * 1.12, y = f.y + Math.sin(t) * r;
    if (i) c.lineTo(x, y);
    else c.moveTo(x, y);
  }
  c.stroke();
  c.font = "600 16px Mukta, sans-serif";
  c.fillStyle = ink("blue");
  const w = c.measureText(text).width;
  c.fillText(text, Math.max(6, Math.min(width - w - 6, f.x - w / 2)), f.y - size * 2.4);
  c.restore();
}
