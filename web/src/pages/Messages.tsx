import { useState } from "react";
import { api, useLoad, when } from "../lib/api";
import { Check, Gate, Labeled, STATE_WORD, useAct, useSay } from "../ui";
import type { TabProps } from "./Event";
import type { Resp } from "./Responses";

const STARTERS = [
  { name: "You are selected", subject: "You are in: {{event}}", body: "Hi {{name}},\n\nYou have a place at {{event}} on {{date}}, {{venue}}.\n\nYour ticket, and a button to say whether you are coming:\n{{link}}" },
  { name: "Reminder", subject: "Tomorrow: {{event}}", body: "Hi {{name}},\n\n{{event}} is on {{date}} at {{venue}}. Carry your college ID. Your ticket:\n{{link}}" },
  { name: "Not this time", subject: "About {{event}}", body: "Hi {{name}},\n\nWe could not offer you a place at {{event}} this time. Thank you for applying." },
];

export const waNumber = (phone: string) => {
  const d = phone.replace(/\D/g, "");
  return d.length === 10 ? "91" + d : d;
};

export default function Messages({ base }: TabProps) {
  const people = useLoad<{ responses: Resp[] }>(base + "/responses");
  const saved = useLoad(base + "/templates");
  const sent = useLoad(base + "/messages", 5000);
  const [who, setWho] = useState("accepted");
  const [subject, setSubject] = useState(STARTERS[0].subject);
  const [body, setBody] = useState(STARTERS[0].body);
  const [calendar, setCalendar] = useState(true);
  const [preview, setPreview] = useState<any[]>();
  const { run, busy } = useAct();
  const say = useSay();
  const ids = (people.data?.responses || []).filter((r) => (who === "going" ? r.rsvp === "yes" : who === "silent" ? r.state === "accepted" && !r.rsvp : r.state === who)).map((r) => r.id);
  const templates = [...STARTERS, ...(saved.data?.templates || [])];
  const message = { ids, subject, body };

  return (
    <Gate error={people.error} loading={!people.data}>
      {sent.data && !sent.data.mail && <p className="note">No mail server is set up, so mail waits in the queue. WhatsApp links below work now.</p>}
      <div className="builder">
        <form onSubmit={(e) => { e.preventDefault(); if (confirm(`Send to ${ids.length} people?`)) run(async () => { const r = await api("POST", base + "/messages", { ...message, calendar }); setPreview(undefined); await sent.reload(); say(`${r.queued} queued`); }); }}>
          <div className="inline">
            <Labeled label="To">{(id) => (
              <select id={id} value={who} onChange={(e) => { setWho(e.target.value); setPreview(undefined); }}>
                {["accepted", "shortlisted", "submitted", "waitlisted", "rejected"].map((s) => <option key={s} value={s}>{STATE_WORD[s]}</option>)}
                <option value="going">Said they are coming</option><option value="silent">Confirmed, no RSVP yet</option>
              </select>
            )}</Labeled>
            <Labeled label="Start from">{(id) => (
              <select id={id} value="" onChange={(e) => { const t = templates[Number(e.target.value)]; setSubject(t.subject); setBody(t.body); setPreview(undefined); }}>
                <option value="" disabled>Choose a template</option>{templates.map((t: any, i) => <option key={t.name + i} value={i}>{t.name}</option>)}
              </select>
            )}</Labeled>
          </div>
          <Labeled label="Subject">{(id) => <input id={id} required value={subject} onChange={(e) => setSubject(e.target.value)} />}</Labeled>
          <Labeled label="Message" hint="These fill in per person: {{name}} {{event}} {{venue}} {{date}} {{state}} {{link}}">
            {(id, d) => <textarea id={id} aria-describedby={d} rows={10} required value={body} onChange={(e) => setBody(e.target.value)} />}
          </Labeled>
          <Check label="Attach a calendar file" checked={calendar} onChange={setCalendar} />
          <div className="actions">
            <button type="button" className="btn" disabled={busy || !ids.length} onClick={() => run(async () => setPreview((await api("POST", base + "/messages/preview", message)).messages))}>Preview</button>
            <button className="btn go" disabled={busy || !ids.length}>Mail {ids.length}</button>
            <button type="button" className="btn plain" onClick={() => { const name = prompt("Name this template"); if (name) run(async () => { await api("POST", base + "/templates", { name, subject, body }); await saved.reload(); }, "Template saved"); }}>Save as template</button>
          </div>
        </form>
        <aside className="preview">
          <h2>Preview</h2>
          {!preview && <p className="hint">Preview shows the exact text for each person, with a WhatsApp link that opens your own WhatsApp.</p>}
          {preview?.slice(0, 1).map((m) => <article key={m.id} className="mail"><b>{m.subject}</b><p>{m.body}</p></article>)}
          <ul className="rows tight">
            {preview?.map((m) => (
              <li key={m.id} className="row"><b>{m.name}</b>
                {m.phone ? <a className="btn" target="_blank" rel="noreferrer" href={`https://wa.me/${waNumber(m.phone)}?text=${encodeURIComponent(m.body)}`}>WhatsApp</a> : <span className="hint">no phone</span>}</li>
            ))}
          </ul>
        </aside>
      </div>
      <div className="head"><h2>Delivery</h2><button className="btn" onClick={() => run(async () => { await api("POST", base + "/messages/retry"); await sent.reload(); }, "Retrying")}>Retry unsent</button></div>
      {sent.data?.messages.length === 0 ? <p className="empty">Nothing sent yet.</p> : (
        <div className="table-wrap" role="region" aria-label="Table" tabIndex={0}><table>
          <thead><tr><th>To</th><th>Subject</th><th>State</th><th>When</th></tr></thead>
          <tbody>{sent.data?.messages.map((m: any) => (
            <tr key={m.id}><td>{m.target}</td><td>{m.subject}</td><td><span className={"tag " + m.state}>{m.state}</span>{m.last_error && <small>{m.attempts} tries: {m.last_error}</small>}</td><td className="num">{when(m.sent_at || m.created_at)}</td></tr>
          ))}</tbody>
        </table></div>
      )}
    </Gate>
  );
}
