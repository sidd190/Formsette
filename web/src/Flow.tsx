// The home page picture: sign-ups run in, become a ticket, and walk to a seat. The code is a real QR code.
import QRCode from "qrcode";
import { useEffect, useRef } from "react";
import { ink } from "./lib/ink";
import { drawFigure, figure, fit, rand, reducedMotion } from "./lib/crowd";

const ANSWERS = ["Asha, 1st year", "Ravi, tech team", "Meera, design", "You", "Imran, 3rd year", "Zoya, needs a laptop", "Kabir, walk-in", "Nisha, 2nd year", "Dev, vegetarian", "Tenzin, robotics", "Farah, 1st year"];
const FIRST = 3; // the line "You" comes in on
const SEATS = 48, EVERY = 0.42, WALK = 3.4, LOOP = SEATS * EVERY + WALK + 5;
const FLIP = 5; // seconds a code stays; the real one stays 30

const code = (n: number) => QRCode.create(`Formsette sample ticket ${n}`, { errorCorrectionLevel: "L" }).modules;
const ease = (k: number) => (k < 0.5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2);
const clamp = (v: number) => Math.max(0, Math.min(1, v));
const people = Array.from({ length: SEATS }, (_, i) => Object.assign(figure("s" + i, 0, 0), { speed: 1 }));

export function Flow() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const el = ref.current!;
    const INK = ink("ink"), GROUND = ink("brand"), BLUE = ink("blue");
    people[FIRST].shirt = BLUE;
    let view = fit(el), raf = 0, seen = true;
    const codes = Array.from({ length: 4 }, (_, i) => code(i));

    const draw = (t: number) => {
      const { c, w, h } = view, small = w < 820;
      c.clearRect(0, 0, w, h);
      const S = small ? Math.min(150, w * 0.38) : Math.min(270, h * 0.64), gx = small ? w * 0.18 : w * 0.46 - S / 2, gy = h / 2 - S / 2 - 8, mid = gy + S / 2;
      c.textBaseline = "middle";
      c.font = '400 11px "Martian Mono", monospace';

      // answers come in on their own lines and gather at the ticket
      const lines = small ? 7 : ANSWERS.length;
      for (let i = 0; i < lines; i++) {
        const y0 = 26 + (i * (h - 84)) / (lines - 1), y1 = mid + (i - (lines - 1) / 2) * 8, you = i === FIRST;
        const at = (u: number): [number, number] => [u * gx, y0 + (y1 - y0) * ease(clamp((u - 0.48) / 0.52))];
        c.strokeStyle = you ? BLUE : INK;
        c.lineWidth = you ? 2.5 : 1;
        c.beginPath();
        for (let u = 0; u <= 1.001; u += 0.02) c.lineTo(...at(u));
        c.stroke();
        for (const k of [0, 0.5]) {
          const u = (t * 0.075 + rand("line" + i, 1) + k) % 1, [x, y] = at(u);
          const wide = c.measureText(ANSWERS[i]).width + 18;
          if (!small && u < 0.46) {
            c.globalAlpha = clamp(Math.min(u * 10, (0.46 - u) * 10));
            c.fillStyle = you ? BLUE : "#fff";
            c.fillRect(x, y - 12, wide, 24);
            c.strokeStyle = INK;
            c.lineWidth = 1;
            c.strokeRect(x + 0.5, y - 11.5, wide, 23);
            c.fillStyle = you ? "#fff" : INK;
            c.fillText(ANSWERS[i], x + 9, y + 1);
            c.globalAlpha = 1;
          } else {
            const [nx, ny] = at(Math.min(1, u + 0.01));
            c.save();
            c.translate(x, y);
            c.rotate(Math.atan2(ny - y, nx - x || 1));
            c.fillStyle = you ? BLUE : INK;
            c.fillRect(-11, -3.5, 22, 7);
            c.restore();
          }
        }
      }

      // the room, and people walking to their seats
      const now = t % LOOP, cols = small ? 3 : 8, rows = SEATS / 8, size = small ? 7 : Math.min(12, h / 40);
      const gap = size * 3.1, x0 = w - (small ? 10 : Math.max(40, w * 0.03)) - cols * gap, y0 = mid - (rows * gap) / 2 + gap / 2, out = gx + S;
      c.lineWidth = 1;
      c.strokeStyle = INK;
      c.setLineDash([2, 5]);
      for (let r = 0; r < rows; r++) {
        const y = y0 + r * gap - gap / 2;
        c.beginPath();
        for (let k = 0; k <= 1.001; k += 0.04) c.lineTo(out + (x0 - gap - out) * k, mid + (y - mid) * ease(k));
        c.stroke();
      }
      c.setLineDash([]);
      const leaving = clamp((now - (LOOP - 1.2)) / 1);
      for (let r = 0; r < rows; r++) for (let s = 0; s < cols; s++) c.strokeRect(x0 + s * gap - size, y0 + r * gap - size, size * 2, size * 2);
      people.forEach((f, i) => {
        const seat = (i * 19) % SEATS, s = seat % 8, r = seat >> 3;
        if (s >= cols) return;
        const k = (now - i * EVERY) / WALK;
        if (k < 0) return;
        const sx = x0 + s * gap, sy = y0 + r * gap, door = x0 - gap;
        const reach = (sx - out) * clamp(k / 0.93), x = out + reach, aisle = sy - gap / 2, y = k > 0.93 ? aisle + (sy - aisle) * ease(clamp((k - 0.93) / 0.07)) : mid + (aisle - mid) * ease(clamp(reach / (door - out)));
        Object.assign(f, { tx: k < 1 ? x + 9 : x, ty: y, phase: now * 4 + i, x, y });
        c.globalAlpha = 1 - leaving;
        c.save();
        c.globalAlpha = 1 - leaving;
        if (k >= 1) { c.fillStyle = i === FIRST ? BLUE : "#fff"; c.fillRect(sx - size + 1, sy - size + 1, size * 2 - 2, size * 2 - 2); }
        c.restore();
        if (leaving < 1) { f.faded = leaving > 0; drawFigure(c, f, size); }
        c.globalAlpha = 1;
      });

      // the ticket: a stack of codes, the front one replaced in a sweep
      c.lineWidth = 1;
      c.strokeStyle = INK;
      for (const k of [2, 1, 0]) {
        c.fillStyle = k ? GROUND : "#fff";
        c.fillRect(gx + k * 10, gy - k * 10, S, S);
        c.strokeRect(gx + k * 10 + 0.5, gy - k * 10 + 0.5, S, S);
      }
      const n = Math.floor(t / FLIP), [old, fresh] = [codes[n % 4], codes[(n + 1) % 4]], sweep = clamp(((t % FLIP) - (FLIP - 0.9)) / 0.9) * 1.25;
      const cells = fresh.size, m = S * 0.09, u = (S - 2 * m) / cells;
      c.fillStyle = INK;
      for (let y = 0; y < cells; y++) for (let x = 0; x < cells; x++) {
        const turn = clamp((sweep - (x + y) / (2 * cells)) * 5), on = (turn < 0.5 ? old : fresh).data[y * cells + x];
        const grow = Math.abs(1 - 2 * turn) * u;
        if (on) c.fillRect(gx + m + x * u + (u - grow) / 2, gy + m + y * u + (u - grow) / 2, grow + 0.3, grow + 0.3);
      }
      for (const [x, y] of [[0, 0], [S, 0], [0, S], [S, S]]) c.fillRect(gx + x - 3, gy + y - 3, 7, 7);

      const tag = (text: string, x: number) => {
        const wide = c.measureText(text).width + 16;
        c.fillStyle = GROUND;
        c.fillRect(Math.min(x, w - wide - 8), h - 32, wide, 22);
        c.strokeRect(Math.min(x, w - wide - 8) + 0.5, h - 31.5, wide, 21);
        c.fillStyle = INK;
        c.fillText(text, Math.min(x, w - wide - 8) + 8, h - 20);
      };
      tag("the form", small ? 10 : 40);
      tag("the ticket", gx + S / 2 - 48);
      tag("the room", x0 + (cols * gap) / 2 - 46);
    };

    const still = reducedMotion(), start = performance.now() - 9000;
    const loop = (now: number) => { if (seen) draw((now - start) / 1000); raf = requestAnimationFrame(loop); };
    const again = () => { view = fit(el); draw(still ? 17 : (performance.now() - start) / 1000); };
    const resize = new ResizeObserver(again);
    const watch = new IntersectionObserver(([e]) => { seen = e.isIntersecting; });
    resize.observe(el);
    watch.observe(el);
    document.fonts.ready.then(again);
    if (!still) raf = requestAnimationFrame(loop);
    return () => { cancelAnimationFrame(raf); resize.disconnect(); watch.disconnect(); };
  }, []);
  return <canvas ref={ref} className="flow" role="img" aria-label="Sign-ups flow into a QR ticket, and people walk from the ticket to their seats" />;
}
