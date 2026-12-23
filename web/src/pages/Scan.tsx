// The door. Used one-handed, in bad light, by someone tired: huge verdict, colour and shape and sound.
import { Empty } from "../ui";
import jsQR from "jsqr";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "wouter";
import { api, ApiError, clock } from "../lib/api";
import { VerdictFace } from "../Verdict";
import { applyLocal, newOpID, readTicket, type GateEvent, type Op, type Person, type Verdict } from "../lib/gate";

type Roster = { event: GateEvent; people: Person[]; skew: number; at: number };
const load = <T,>(key: string, fallback: T): T => { try { return JSON.parse(localStorage.getItem(key) || "") as T; } catch { return fallback; } };

let audio: AudioContext | undefined;
function signal(kind: Verdict["kind"]) {
  navigator.vibrate?.(kind === "in" ? 80 : kind === "check" ? [80, 60, 80] : 400);
  try {
    audio ||= new AudioContext();
    const tones = kind === "in" ? [880, 1320] : kind === "check" ? [660, 660] : [180];
    tones.forEach((f, i) => {
      const o = audio!.createOscillator(), g = audio!.createGain(), t = audio!.currentTime + i * 0.16;
      o.type = kind === "stop" ? "sawtooth" : "square";
      o.frequency.value = f;
      g.gain.setValueAtTime(0.15, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + (kind === "stop" ? 0.5 : 0.14));
      o.connect(g).connect(audio!.destination);
      o.start(t);
      o.stop(t + 0.55);
    });
  } catch { /* sound is a bonus */ }
}

export default function Scan({ org, id }: { org: string; id: string }) {
  const base = `/orgs/${org}/events/${id}`;
  const [roster, setRoster] = useState<Roster | null>(() => load("fs.roster." + id, null));
  const [queue, setQueue] = useState<Op[]>(() => load("fs.queue." + id, []));
  const [gate, setGate] = useState(() => localStorage.getItem("fs.gate") || "");
  const [online, setOnline] = useState(true);
  const [auth, setAuth] = useState(true);
  const [verdict, setVerdict] = useState<Verdict>();
  const [mode, setMode] = useState<"scan" | "find" | "walkin">("scan");
  const [out, setOut] = useState(false);
  const [problems, setProblems] = useState<string[]>([]);
  // Refs hold the truth: scans and syncs overlap, and state would be stale inside them.
  const q = useRef(queue), r = useRef(roster), g = useRef(gate);
  g.current = gate;
  const saveQueue = (next: Op[]) => { q.current = next; setQueue(next); localStorage.setItem("fs.queue." + id, JSON.stringify(next)); };
  const saveRoster = (next: Roster) => { r.current = next; setRoster(next); localStorage.setItem("fs.roster." + id, JSON.stringify(next)); };

  const syncing = useRef(false);
  const sync = useCallback(async () => {
    if (syncing.current) return;
    syncing.current = true;
    try {
      const sent = q.current.slice(0, 500);
      let fresh: { people: Person[]; serverTime: number; results?: any[] };
      let event = r.current?.event;
      if (!event || !sent.length) {
        const got = await api("GET", base + "/checkin/roster");
        fresh = got;
        event = got.event;
      } else {
        fresh = await api("POST", base + "/checkin/sync", { gate: g.current, ops: sent });
        const done = new Set(sent.map((o) => o.id));
        saveQueue(q.current.filter((o) => !done.has(o.id)));
        // A walk-in may have matched an existing registration: point Undo at it.
        // The server may also refuse a walk-in this phone let through.
        setVerdict((v) => {
          const hit = v && fresh.results!.find((x) => x.id === v.reg);
          if (!v || !hit) return v;
          if (!["ok", "duplicate"].includes(hit.result)) return { kind: "stop", title: "Not recorded", detail: hit.message || hit.result };
          return hit.reg ? { ...v, reg: hit.reg } : v;
        });
        const bad = fresh.results!.filter((x) => !["ok", "duplicate"].includes(x.result)).map((x) => `${x.name || "Unknown ticket"}: ${x.message || x.result}`);
        if (bad.length) setProblems((p) => [...bad, ...p].slice(0, 20));
      }
      // Re-apply anything done while the request was in the air.
      const people = q.current.reduce((list, op) => applyLocal(list, op, g.current), fresh.people);
      saveRoster({ event: event!, people, skew: fresh.serverTime - Math.floor(Date.now() / 1000), at: Date.now() });
      setOnline(true);
      setAuth(true);
    } catch (e) {
      const status = (e as ApiError).status;
      setOnline(status !== 0);
      if (status === 401 || status === 403 || status === 404) setAuth(false);
    } finally {
      syncing.current = false;
    }
  }, [base]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    sync();
    const t = setInterval(sync, 5000);
    addEventListener("online", sync);
    let lock: any;
    (navigator as any).wakeLock?.request("screen").then((l: any) => (lock = l)).catch(() => {});
    return () => { clearInterval(t); removeEventListener("online", sync); lock?.release(); };
  }, [sync]);

  const now = () => Math.floor(Date.now() / 1000) + (r.current?.skew || 0);
  const show = (v: Verdict) => { setVerdict(v); signal(v.kind); };

  const act = (op: Omit<Op, "id" | "at">) => {
    const full: Op = { ...op, id: newOpID(), at: now() };
    saveQueue([...q.current, full]);
    saveRoster({ ...r.current!, people: applyLocal(r.current!.people, full, g.current) });
    sync();
    return full;
  };

  const admit = (p: Person, code: string | undefined, idCheck: boolean) => {
    const id_ = p.enrollment ? `${p.name}, ${p.enrollment}` : p.name;
    if (out) {
      if (!p.inAt) return show({ kind: "stop", title: "Not inside", detail: `${p.name} never checked in.` });
      act({ kind: "out", reg: p.id, code });
      return show({ kind: "in", title: "Out", detail: id_, reg: p.id });
    }
    if (p.inAt) return show({ kind: "check", title: "Already in", detail: `${id_}. Entered ${clock(p.inAt)}${p.gate ? ` at ${p.gate}` : ""}.`, reg: p.id });
    // Holding a saved code is not enough: nothing is recorded until the volunteer has seen the ID.
    if (idCheck) return show({ kind: "check", title: "Check ID", detail: `Let in only if the card says ${id_}.`, ask: { kind: "in", reg: p.id, code }, who: id_ });
    act({ kind: "in", reg: p.id, code });
    show({ kind: "in", title: "Come in", detail: id_, reg: p.id });
  };

  const onCode = async (code: string) => {
    if (!r.current) return;
    if (!crypto.subtle) return show({ kind: "stop", title: "Needs HTTPS", detail: "Tickets cannot be verified on an insecure address." });
    const t = await readTicket(code, r.current.event, r.current.people, now());
    if (t.problem) show(t.problem);
    else admit(t.person!, code, t.idCheck);
  };

  const walkIn = (v: Partial<Op>) => {
    const num = v.enrollment?.trim().toUpperCase(), name = v.name!.trim().toLowerCase();
    const no = r.current!.people.filter((p) => p.state === "rejected");
    if (num && no.some((p) => p.enrollment === num))
      return show({ kind: "stop", title: "Not selected", detail: `${v.name} was not selected. An organizer has to confirm them first.` });
    if (no.some((p) => p.name.toLowerCase() === name) && !confirm(`Someone called ${v.name} was not selected. Is this a different person?`)) return;
    const op = act({ kind: "walkin", reg: "", ...v });
    show({ kind: "in", title: "Come in", detail: v.name!, reg: op.id });
    setMode("scan");
  };

  const undo = (regID: string) => {
    const reason = prompt("Why undo this check-in?")?.trim();
    if (!reason) return;
    // A walk-in not yet sent is simply dropped from the queue.
    if (q.current.some((o) => o.id === regID && o.kind === "walkin")) {
      saveQueue(q.current.filter((o) => o.id !== regID && o.reg !== regID));
      saveRoster({ ...r.current!, people: r.current!.people.filter((p) => p.id !== regID) });
    } else act({ kind: "undo", reg: regID, reason });
    setVerdict(undefined);
  };

  if (!roster)
    return <main className="scan"><Empty>{auth ? (online ? "Fetching the list" : "Connect once to download the list. After that the gate works offline.") : <><Link href="/login">Sign in</Link> with an account that may run this gate.</>}</Empty></main>;

  const inside = roster.people.filter((p) => p.inAt).length;
  return (
    <main className="scan">
      <header>
        <Link href="/app" className="btn plain">Leave</Link>
        <b>{roster.event.title}</b>
        <span className="net" data-on={online && auth}>{online && auth ? "Synced" : auth ? "Offline" : "Signed out"}{queue.length > 0 && `, ${queue.length} waiting`}</span>
      </header>
      {!auth && <p className="note">Scans are kept on this phone. <Link href="/login">Sign in again</Link> to send them.</p>}
      <div className="stage">
        {mode === "scan" && <Camera paused={!!verdict} onCode={onCode} />}
        {mode === "find" && <Find people={roster.people} pick={(p) => (p.state === "accepted" ? admit(p, undefined, false) : show({ kind: "stop", title: "Not selected", detail: `${p.name} is ${p.state}.` }))} />}
        {mode === "walkin" && <WalkIn add={walkIn} />}
      </div>
      {problems.length > 0 && <details className="problems"><summary>{problems.length} not recorded by the server</summary><ul>{problems.map((p, i) => <li key={i}>{p}</li>)}</ul><button className="btn" onClick={() => setProblems([])}>Clear</button></details>}
      <footer>
        <p className="tally"><b>{inside}</b> in <span>of {roster.people.filter((p) => p.state === "accepted").length}</span></p>
        <div className="settings-row">
          <label>Gate <input value={gate} maxLength={40} placeholder="Main door" onChange={(e) => { setGate(e.target.value); localStorage.setItem("fs.gate", e.target.value); }} /></label>
          {roster.event.checkout && <label className="check"><input type="checkbox" checked={out} onChange={(e) => setOut(e.target.checked)} /><span>Checking out</span></label>}
        </div>
        <nav aria-label="Gate">
          {([["scan", "Scan"], ["find", "Find by name"], ...(roster.event.walkIns ? [["walkin", "Walk-in"]] : [])] as const).map(([v, n]) => (
            <button key={v} className="btn" aria-pressed={mode === v} onClick={() => setMode(v as typeof mode)}>{n}</button>
          ))}
        </nav>
      </footer>
      {verdict && (
        <div className={"verdict " + verdict.kind} role="alertdialog" aria-label={verdict.title} aria-describedby="vd">
          <VerdictFace kind={verdict.kind} title={verdict.title} detail={verdict.detail}>
            {verdict.reg && !out && <button className="btn" onClick={() => undo(verdict.reg!)}>Undo</button>}
            {verdict.ask && <button className="btn" onClick={() => { const { ask, who } = verdict; act(ask!); show({ kind: "in", title: "Come in", detail: who!, reg: ask!.reg }); }}>ID matches, let in</button>}
            <button className="btn big" autoFocus onClick={() => setVerdict(undefined)}>{verdict.ask ? "Do not let in" : "Next person"}</button>
          </VerdictFace>
        </div>
      )}
    </main>
  );
}

function Camera({ onCode, paused }: { onCode: (c: string) => void; paused: boolean }) {
  const video = useRef<HTMLVideoElement>(null);
  const [failed, setFailed] = useState("");
  const [torch, setTorch] = useState<boolean>();
  const track = useRef<MediaStreamTrack>(undefined);
  const cb = useRef(onCode), hold = useRef(paused), last = useRef({ code: "", at: 0 });
  cb.current = onCode;
  hold.current = paused;
  useEffect(() => {
    let stream: MediaStream | undefined, timer = 0, stopped = false;
    const canvas = document.createElement("canvas");
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
        if (stopped) return stream.getTracks().forEach((t) => t.stop());
        track.current = stream.getVideoTracks()[0];
        if ((track.current.getCapabilities?.() as any)?.torch) setTorch(false);
        video.current!.srcObject = stream;
        await video.current!.play();
        const tick = () => {
          const v = video.current;
          if (v && v.videoWidth) {
            const k = Math.min(1, 640 / v.videoWidth);
            canvas.width = v.videoWidth * k;
            canvas.height = v.videoHeight * k;
            const c = canvas.getContext("2d", { willReadFrequently: true })!;
            c.drawImage(v, 0, 0, canvas.width, canvas.height);
            const hit = jsQR(c.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height);
            // Do not judge the same code twice while it is still in front of the lens.
            if (hit?.data) {
              const fresh = hit.data !== last.current.code || Date.now() - last.current.at > 3000;
              last.current = { code: hit.data, at: Date.now() };
              // Frames seen behind a verdict still count, so dismissing it does not re-read the same ticket.
              if (fresh && !hold.current) cb.current(hit.data);
            }
          }
          timer = window.setTimeout(tick, 120);
        };
        tick();
      } catch {
        setFailed("No camera. Allow camera access, or use Find by name.");
      }
    })();
    return () => { stopped = true; clearTimeout(timer); stream?.getTracks().forEach((t) => t.stop()); };
  }, []);
  if (failed) return <Empty>{failed}</Empty>;
  return (
    <div className="camera">
      <video ref={video} playsInline muted aria-label="Camera: point at a ticket" />
      {torch !== undefined && <button className="btn torch" aria-pressed={torch} onClick={() => { track.current?.applyConstraints({ advanced: [{ torch: !torch } as any] }); setTorch(!torch); }}>Torch</button>}
    </div>
  );
}

function Find({ people, pick }: { people: Person[]; pick: (p: Person) => void }) {
  const [s, setS] = useState("");
  const needle = s.trim().toLowerCase();
  const hits = needle ? people.filter((p) => (p.name + " " + p.enrollment).toLowerCase().includes(needle)).slice(0, 30) : [];
  return (
    <div className="find">
      <label>Name or enrollment number <input type="search" autoFocus value={s} onChange={(e) => setS(e.target.value)} /></label>
      <ul>
        {hits.map((p) => <li key={p.id}><button onClick={() => pick(p)}><b>{p.name}</b><span>{p.enrollment} {p.inAt ? `in ${clock(p.inAt)}` : p.state !== "accepted" ? p.state : ""}</span></button></li>)}
      </ul>
      {needle && hits.length === 0 && <Empty>Nobody by that name.</Empty>}
    </div>
  );
}

function WalkIn({ add }: { add: (v: Partial<Op>) => void }) {
  const [v, setV] = useState({ name: "", email: "", enrollment: "", phone: "" });
  return (
    <form className="find" onSubmit={(e) => { e.preventDefault(); add(v); }}>
      {([["name", "Name", "text"], ["enrollment", "Enrollment number", "text"], ["email", "Email, if they have it handy", "email"], ["phone", "Phone", "tel"]] as const).map(([k, label, type]) => (
        <label key={k}>{label}<input type={type} required={k === "name"} value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })} /></label>
      ))}
      <button className="btn go big">Add and let in</button>
    </form>
  );
}
