import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import Lenis from "lenis";
import { useEffect, useRef, useState } from "react";
import { Link } from "wouter";
import { drawFigure, fit, mark, reducedMotion, step } from "../lib/crowd";
import { arrange, crowd, STAGES, YOU } from "../lib/journey";
import { StageScreen } from "../StageScreen";

gsap.registerPlugin(ScrollTrigger);

/** The ground for a stage: door and tube light, or the ruled sheet. */
function scenery(c: CanvasRenderingContext2D, stage: number, box: { x: number; y: number; w: number; h: number }, size: number) {
  if (stage === 4 || stage === 5) {
    const x = box.x + box.w * 0.71;
    c.fillStyle = "#1d2633";
    c.fillRect(x, box.y, box.w * 0.29, box.h);
    c.fillStyle = "rgba(237,246,241,.12)"; // light spilling out of the door
    c.beginPath();
    c.moveTo(x, box.y + box.h * 0.43);
    c.lineTo(x - box.w * 0.28, box.y + box.h * 0.28);
    c.lineTo(x - box.w * 0.28, box.y + box.h * 0.72);
    c.lineTo(x, box.y + box.h * 0.57);
    c.fill();
    c.fillStyle = "#edf6f1";
    c.fillRect(x - 3, box.y + box.h * 0.43, 7, box.h * 0.14);
  }
  if (stage === 6) {
    c.fillStyle = "#1d2633";
    c.fillRect(box.x, box.y - size * 2, box.w, box.h + size * 5);
    c.fillStyle = "#e0301e";
    c.fillRect(box.x + box.w * 0.1, box.y - size * 4.5, box.w * 0.8, size * 2); // the stage
  }
  if (stage === 7) {
    c.strokeStyle = "rgba(237,246,241,.28)";
    c.lineWidth = 1;
    for (let r = 0; r <= 10; r++) {
      const y = box.y + box.h * (0.033 + r * 0.095);
      c.beginPath();
      c.moveTo(box.x, y);
      c.lineTo(box.x + box.w, y);
      c.stroke();
    }
    c.fillStyle = "#edf6f1";
    c.fillRect(box.x + box.w * 0.99, box.y, 2, box.h);
  }
}

export default function Landing() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const [stage, setStage] = useState(0);
  const [still] = useState(reducedMotion);
  const current = useRef(0);

  useEffect(() => {
    if (still) return;
    const el = canvas.current!;
    let view = fit(el), raf = 0, last = performance.now();
    const people = crowd(view.w, view.h);
    const lenis = new Lenis();
    lenis.on("scroll", ScrollTrigger.update);
    const trigger = ScrollTrigger.create({
      trigger: track.current!,
      start: "top top",
      end: "bottom bottom",
      onUpdate: (self) => {
        const s = Math.min(STAGES.length - 1, Math.floor(self.progress * STAGES.length));
        current.current = s;
        setStage(s);
      },
    });
    const draw = (t: number) => {
      lenis.raf(t);
      const { c, w, h } = view;
      const s = current.current;
      const { box, size } = arrange(people, s, w, h, t / 1000);
      step(people, Math.min(0.05, (t - last) / 1000), size);
      last = t;
      c.clearRect(0, 0, w, h);
      scenery(c, s, box, size);
      if (el.getBoundingClientRect().bottom > 0) {
        for (const f of people) drawFigure(c, f, size);
        if (s === 2) {
          // Messages arriving: a slip lands beside each chosen person in turn.
          c.fillStyle = "#edf6f1";
          people.forEach((f, i) => {
            const k = (t / 1400 + (i % 17) / 17) % 1;
            if (!f.faded && i % 3 === 0 && k < 0.6) c.fillRect(f.x - size * 0.5, f.y - size * (3 - k * 4), size, size * 0.65);
          });
        }
        mark(c, people[YOU], size, s === 7 ? "you, on the sheet" : "you", w);
      }
      raf = requestAnimationFrame(draw);
    };
    const resize = new ResizeObserver(() => { view = fit(el); ScrollTrigger.refresh(); });
    resize.observe(el);
    raf = requestAnimationFrame(draw);
    return () => { cancelAnimationFrame(raf); resize.disconnect(); trigger.kill(); lenis.destroy(); };
  }, [still]);

  return (
    <div className="landing">
      <header className="land-top">
        <span className="wordmark">Formsette</span>
        <nav>
          <a href="#run">Run it</a>
          <Link href="/login" className="btn">Organizer sign in</Link>
        </nav>
      </header>
      <main>
        <section className="hero">
          <div className="flex-banner">
            {["tl", "tr", "bl", "br"].map((c) => <i key={c} className={"eyelet " + c} aria-hidden="true" />)}
            <h1>From the form to the signed sheet</h1>
          </div>
          <p>Formsette runs one campus event end to end. Sign-ups, shortlist, messages, QR entry at the door, attendance for club hours.</p>
          <p className="scrawl">Follow the one in yellow.</p>
        </section>
        {still ? (
          <ol className="stages-still">
            {STAGES.map(([title, text], i) => <li key={title}><Frame stage={i} /><h2>{title}</h2><p>{text}</p><StageScreen stage={i} /></li>)}
          </ol>
        ) : null}
        {/* The canvas is fixed behind the hero and stays pinned through the journey. */}
        <div ref={track} className="journey" hidden={still}>
          <canvas ref={canvas} className="stage-canvas" role="img" aria-label="A crowd seen from above moving through one event evening" />
          {STAGES.map(([title, text], i) => (
            <section key={title} className="step" data-on={i === stage}>
              <StageScreen stage={i} />
              <h2>{title}</h2>
              <p>{text}</p>
            </section>
          ))}
        </div>
        <section className="truth">
          <h2>What it will not do for you</h2>
          <p>A code proves a ticket was shown, not who held it. A friend can video-call their screen. A volunteer can mark someone by hand. Scanners trust their own clock. The college ID check is still yours.</p>
          <p>It is not a college ERP, a payment system or a general form builder.</p>
        </section>
        <section id="run" className="run">
          <h2>Run it for your club</h2>
          <p>A single program and a SQLite database. No Redis, no queue, no cloud account. Free software under the AGPL.</p>
          <pre tabIndex={0}><code>{`docker build -t formsette .
docker run -p 3300:3300 -v formsette:/data \\
  -e FORMSETTE_BASE_URL=https://events.example.edu formsette
docker exec CONTAINER formsette admin you@example.edu`}</code></pre>
          <p>The last command prints your sign-in link. Then:</p>
          <ol>
            <li>Create your organization and add your team by email.</li>
            <li>Build the form, set seats and a deadline, publish.</li>
            <li>Print the QR poster. Sign-ups start arriving.</li>
            <li>On the night, open the scanner on two phones before the doors do.</li>
          </ol>
          <p>Put HTTPS in front: phones only give a web page the camera over a secure address. <Link href="/api-docs">REST API</Link> and webhooks are included.</p>
          <Link href="/login" className="btn">Organizer sign in</Link>
        </section>
      </main>
      <footer className="foot">Formsette is free software, AGPL-3.0.</footer>
    </div>
  );
}

/** A still picture of one stage, for people who asked for less motion. */
function Frame({ stage }: { stage: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const { c, w, h } = fit(ref.current!);
    // arrange() leaves room for text at the side, so lay out on a larger sheet and crop to the crowd.
    const W = Math.max(701, w / 0.6), H = h / 0.72;
    const people = crowd(W, H);
    const { box, size } = arrange(people, stage, W, H, 0);
    for (const f of people) { f.x = f.tx; f.y = f.ty; }
    c.translate(-box.x, -box.y + size * 2);
    c.scale(1, 0.92);
    scenery(c, stage, box, size);
    for (const f of people) drawFigure(c, f, size);
    mark(c, people[YOU], size, "you", box.x + w);
  }, [stage]);
  return <canvas ref={ref} aria-hidden="true" />;
}
