import QRCode from "qrcode";
import { useEffect, useState } from "react";
import { api, clock, useLoad, when } from "../lib/api";
import { FormFields } from "../FormFields";
import { answerText, type Answers } from "../lib/form";
import { STEP, ticketCode } from "../lib/ticket";
import { Labeled, STATE_WORD, useAct } from "../ui";
import { Banner } from "./Public";
import { Wristband } from "../Wristband";

export default function Mine() {
  // The link token stays in the fragment and in this tab; it never reaches server logs.
  const [token] = useState(() => {
    const t = location.hash.slice(1) || localStorage.getItem("fs.ticket") || "";
    if (t) localStorage.setItem("fs.ticket", t);
    return t;
  });
  const me = useLoad(token ? "/r" : null, 20000, token);
  const [editing, setEditing] = useState(false);
  const [cached] = useState(() => { try { return JSON.parse(localStorage.getItem("fs.mine") || "null"); } catch { return null; } });
  useEffect(() => { if (me.data) localStorage.setItem("fs.mine", JSON.stringify(me.data)); }, [me.data]);
  const { run, busy } = useAct();
  // The ticket must open in a basement with no signal.
  const d = me.data || (me.error?.status === 0 && cached?.ticket ? cached : undefined);

  if (!token || (me.error && !d)) return <main className="night-page"><p className="empty">{me.error?.message || "Open the link from your confirmation mail."}</p></main>;
  if (!d) return <p className="empty" aria-busy="true">Loading</p>;
  const ev = d.event;
  const post = (path: string, body: unknown, done?: string) => run(async () => { await api("POST", path, body, token); await me.reload(); }, done);
  const download = () => run(async () => {
    const data = await api("GET", "/r/export", undefined, token);
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
    a.download = "my-data.json";
    a.click();
  });
  const calendar = () => run(async () => {
    const res = await fetch("/api/r/calendar", { headers: { "X-Ticket": token } });
    if (!res.ok) throw new Error("Could not make the calendar file.");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(await res.blob());
    a.download = "event.ics";
    a.click();
  });

  return (
    <main className="night-page">
      <Banner title={ev.title} meta={[when(ev.startsAt), ev.venue]} />
      <div className="sheet">
        <p className="state-line">{d.name}: <b>{STATE_WORD[d.state]}</b>{d.arrivedAt > 0 && <>, checked in at {clock(d.arrivedAt)}</>}</p>
        {d.ticket && <Ticket event={ev.id} reg={d.id} name={d.name} enrollment={d.enrollment} ticket={d.ticket} rotating={ev.ticketMode === "rotating"} />}
        {ev.rsvp && d.state === "accepted" && (
          <div className="rsvp">
            <h2>Are you coming?</h2>
            <button className="btn" aria-pressed={d.rsvp === "yes"} disabled={busy} onClick={() => post("/r/rsvp", { rsvp: "yes" })}>Yes, I am coming</button>
            <button className="btn" aria-pressed={d.rsvp === "no"} disabled={busy} onClick={() => post("/r/rsvp", { rsvp: "no" })}>I cannot come</button>
            <p className="hint" role="status">{d.rsvp === "yes" ? "See you there. You can change this." : d.rsvp === "no" ? "Noted. You can change this." : ""}</p>
          </div>
        )}
        {editing ? <Edit d={d} token={token} done={() => { setEditing(false); me.reload(); }} /> : (
          <>
            <dl>
              {[["Email", d.email], ["Enrollment number", d.enrollment], ["Phone", d.phone]].filter((x) => x[1]).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
              {d.form.sections.flatMap((s: any) => s.fields).filter((f: any) => d.answers[f.id] !== undefined).map((f: any) => <div key={f.id}><dt>{f.label}</dt><dd>{answerText(d.answers[f.id])}</dd></div>)}
            </dl>
            <div className="actions">
              {d.editable && <button className="btn" onClick={() => setEditing(true)}>Change my answers</button>}
              <button className="btn" onClick={calendar}>Add to calendar</button>
              {d.state !== "cancelled" && <button className="btn" disabled={busy} onClick={() => confirm("Cancel your registration? Your place goes to someone else.") && post("/r/cancel", {}, "Cancelled")}>Cancel registration</button>}
            </div>
            <details>
              <summary>My data</summary>
              <button className="btn" onClick={download}>Download everything</button>
              <button className="btn plain danger" onClick={() => confirm("Delete your name, contact details, answers and files? This cannot be undone.") && run(async () => { await api("POST", "/r/erase", {}, token); localStorage.removeItem("fs.ticket"); localStorage.removeItem("fs.mine"); location.assign("/"); })}>Delete my data</button>
            </details>
          </>
        )}
      </div>
    </main>
  );
}

function Ticket({ event, reg, name, enrollment, ticket, rotating }: { event: string; reg: string; name: string; enrollment: string; ticket: { secret: string; fixed: string; serverTime: number }; rotating: boolean }) {
  const [fixed, setFixed] = useState(!rotating || !crypto.subtle);
  const [img, setImg] = useState("");
  const [left, setLeft] = useState(STEP);
  // The server's clock decides, so measure how far off this phone is.
  const [skew] = useState(() => ticket.serverTime - Math.floor(Date.now() / 1000));
  useEffect(() => {
    let shown = -1, alive = true;
    const draw = async () => {
      const now = Math.floor(Date.now() / 1000) + skew;
      const step = fixed ? 0 : Math.floor(now / STEP);
      setLeft(STEP - (now % STEP));
      if (step === shown) return;
      shown = step;
      const code = fixed ? ticket.fixed : await ticketCode(ticket.secret, event, reg, step);
      const url = await QRCode.toDataURL(code, { margin: 2, width: 560, errorCorrectionLevel: "M" });
      if (alive) setImg(url);
    };
    draw();
    const t = setInterval(draw, 500);
    return () => { alive = false; clearInterval(t); };
  }, [fixed, ticket.secret, ticket.fixed, event, reg, skew]);
  return (
    <Wristband img={img} name={name} sub={enrollment}>
        {!fixed && <span className="timer"><i style={{ transform: `scaleX(${left / STEP})` }} />new code in {left}s</span>}
        {fixed && rotating && <span>Fixed code: the gate will ask for your college ID.</span>}
        {rotating && !!crypto.subtle && <button className="btn plain" onClick={() => setFixed(!fixed)}>{fixed ? "Show the live code" : "Code to print or save"}</button>}
    </Wristband>
  );
}

function Edit({ d, token, done }: { d: any; token: string; done: () => void }) {
  const form = useLoad(`/public/events/${d.event.slug}`);
  const [v, setV] = useState({ name: d.name, enrollment: d.enrollment, phone: d.phone, answers: d.answers as Answers });
  const [files, setFiles] = useState<Record<string, File>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const { run, busy } = useAct();
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    run(async () => {
      let body: any = v;
      if (Object.values(files).some(Boolean)) {
        body = new FormData();
        body.append("data", JSON.stringify(v));
        for (const [id, f] of Object.entries(files)) if (f) body.append(id, f);
      }
      try { await api("PUT", "/r", body, token); } catch (err: any) { setErrors(err.fields || {}); throw err; }
      done();
    }, "Saved");
  };
  if (!form.data) return <p className="empty">Loading</p>;
  return (
    <form onSubmit={save}>
      <Labeled label="Your name" error={errors.name}>{(id) => <input id={id} value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} />}</Labeled>
      <Labeled label="Enrollment number">{(id) => <input id={id} value={v.enrollment} onChange={(e) => setV({ ...v, enrollment: e.target.value })} />}</Labeled>
      <Labeled label="Phone" error={errors.phone}>{(id) => <input id={id} type="tel" value={v.phone} onChange={(e) => setV({ ...v, phone: e.target.value })} />}</Labeled>
      <FormFields form={form.data.form} answers={v.answers} errors={errors} files={files} existing={Object.fromEntries(d.files.map((f: any) => [f.field, f.name]))}
        onAnswer={(id, x) => setV((s) => ({ ...s, answers: { ...s.answers, [id]: x } }))} onFile={(id, f) => setFiles((s) => ({ ...s, [id]: f! }))} />
      <div className="actions"><button className="btn go" disabled={busy}>Save changes</button><button type="button" className="btn plain" onClick={done}>Keep as it was</button></div>
    </form>
  );
}
