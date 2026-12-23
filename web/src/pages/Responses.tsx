import { useMemo, useState } from "react";
import { api, useLoad, when } from "../lib/api";
import { answerText, type Form } from "../lib/form";
import { Gate, Labeled, STATE_WORD, Tag, useAct, Empty } from "../ui";
import type { TabProps } from "./Event";
import { Lanes } from "../Lanes";
import { PersonMark } from "../PersonMark";
import { FormFields } from "../FormFields";

export type Resp = { id: string; name: string; email: string; enrollment: string; phone: string; state: string; rsvp: string; walkIn: boolean; version: number; answers: Record<string, any>; createdAt: number; score: number | null; reviews: number; myRecommend: string; duplicates: string[] };
type List = { responses: Resp[]; forms: Record<string, Form>; blind: boolean };

const NONE: Resp[] = [];
const PAGE = 200; // rows drawn at a time, so a few thousand responses stay quick

export default function Responses({ base, event, role }: TabProps) {
  const list = useLoad<List>(base + "/responses");
  const [q, setQ] = useState("");
  const [state, setState] = useState("");
  const [only, setOnly] = useState("");
  const [sort, setSort] = useState("time");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [openID, setOpen] = useState("");
  const [hot, setHot] = useState("");
  const [limit, setLimit] = useState(PAGE);
  const { run, busy } = useAct();
  const all = list.data?.responses;
  const shown = useMemo(() => {
    const needle = q.toLowerCase();
    const out = (all || []).filter((r) =>
      (!state || r.state === state) && (only !== "dup" || r.duplicates.length > 0) && (only !== "todo" || !r.myRecommend) &&
      (!needle || [r.name, r.email, r.enrollment, ...Object.values(r.answers).map(answerText)].join(" ").toLowerCase().includes(needle)));
    if (sort === "score") out.sort((a, b) => (b.score ?? -1) - (a.score ?? -1));
    if (sort === "name") out.sort((a, b) => a.name.localeCompare(b.name));
    return out;
  }, [all, q, state, only, sort]);
  const chosen = shown.filter((r) => picked.has(r.id)).map((r) => r.id);
  const move = (to: string) =>
    run(async () => {
      const out = await api("POST", base + "/states", { ids: chosen, state: to });
      setPicked(new Set());
      await list.reload();
      return out;
    }, `Moved to ${STATE_WORD[to]}`);
  const targets = role === "reviewer" ? ["shortlisted", "submitted"] : ["shortlisted", "accepted", "rejected", "waitlisted", "submitted", "cancelled"];
  const open = all?.find((r) => r.id === openID);

  return (
    <Gate error={list.error} loading={!list.data}>
      <div className="filters">
        <Labeled label="Search">{(id) => <input id={id} type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={list.data?.blind ? "Words in answers" : "Name, email, number, answer"} />}</Labeled>
        <Labeled label="State">{(id) => <select id={id} value={state} onChange={(e) => setState(e.target.value)}><option value="">All</option>{Object.entries(STATE_WORD).map(([v, n]) => <option key={v} value={v}>{n} ({all?.filter((r) => r.state === v).length})</option>)}</select>}</Labeled>
        <Labeled label="Show">{(id) => <select id={id} value={only} onChange={(e) => setOnly(e.target.value)}><option value="">Everyone</option><option value="todo">Not reviewed by me</option>{!list.data?.blind && <option value="dup">Possible duplicates</option>}</select>}</Labeled>
        <Labeled label="Order">{(id) => <select id={id} value={sort} onChange={(e) => setSort(e.target.value)}><option value="time">Oldest first</option><option value="score">Best score</option><option value="name">Name</option></select>}</Labeled>
      </div>
      {list.data?.blind && <p className="note">Blind review is on. Names and contacts are hidden.</p>}
      <div className="board">
        <Lanes people={all || NONE} picked={picked} hot={hot} filter={state} onFilter={setState} />
        {chosen.length > 0 && (
          <div className="bulk" role="toolbar" aria-label="Actions for selected">
            <b>{chosen.length} selected</b>
            {targets.map((t) => <button key={t} className="btn" disabled={busy} onClick={() => move(t)}>{STATE_WORD[t]}</button>)}
          </div>
        )}
      </div>
      {shown.length === 0 ? (
        <Empty>{all?.length ? "Nothing matches these filters." : "No responses yet. Share the public page or its QR poster."}</Empty>
      ) : (
        <div className="table-wrap" role="region" aria-label="Table" tabIndex={0}>
          <table>
            <thead>
              <tr>
                <th><input type="checkbox" aria-label="Select all matching" checked={chosen.length === shown.length} onChange={(e) => setPicked(new Set(e.target.checked ? shown.map((r) => r.id) : []))} /></th>
                <th>Person</th><th>State</th><th>Score</th><th>RSVP</th><th>Sent</th>
              </tr>
            </thead>
            <tbody>
              {shown.slice(0, limit).map((r) => (
                <tr key={r.id} data-on={r.id === openID} data-picked={picked.has(r.id)} onMouseEnter={() => shown.length <= 600 && setHot(r.id)} onMouseLeave={() => setHot("")} onFocus={() => shown.length <= 600 && setHot(r.id)}>
                  <td><input type="checkbox" aria-label={`Select ${r.name}`} checked={picked.has(r.id)} onChange={(e) => { const n = new Set(picked); if (e.target.checked) n.add(r.id); else n.delete(r.id); setPicked(n); }} /></td>
                  <td className="who-cell">
                    <span key={r.state} className="hop"><PersonMark id={r.id} band={r.state === "accepted" ? "var(--green)" : undefined} /></span>
                    <button className="who-btn" onClick={() => setOpen(r.id)}>{r.name}</button>
                    <small>{r.enrollment || r.email}{r.duplicates.length > 0 && <em className="dup"> same {r.duplicates.join(", ")}</em>}{r.walkIn && " walk-in"}</small>
                  </td>
                  <td><Tag state={r.state} /></td>
                  <td className="num">{r.score === null ? "" : Math.round(r.score)}{r.myRecommend && <small> you: {r.myRecommend}</small>}</td>
                  <td>{r.rsvp}</td>
                  <td className="num">{when(r.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {shown.length > limit && <button className="btn" onClick={() => setLimit(limit + PAGE)}>Show more ({shown.length - limit} left)</button>}
        </div>
      )}
      {open && <Detail key={open.id} base={base} r={open} form={list.data!.forms[open.version]} rubric={event.settings.rubric || []} role={role} onClose={() => setOpen("")} reload={list.reload} />}
    </Gate>
  );
}

function Detail({ base, r, form, rubric, role, onClose, reload }: { base: string; r: Resp; form?: Form; rubric: { name: string; max: number }[]; role: string; onClose: () => void; reload: () => void }) {
  const d = useLoad(`${base}/responses/${r.id}`);
  const { run, busy } = useAct();
  const [draft, setDraft] = useState<{ scores: Record<string, number>; note: string; recommend: string }>();
  const me = useLoad("/me");
  const [editing, setEditing] = useState(false);
  const mine = d.data?.reviews.find((v: any) => v.user_id === me.data?.user?.id);
  const review = draft || (mine ? { scores: JSON.parse(mine.scores), note: mine.note, recommend: mine.recommend } : { scores: {}, note: "", recommend: "" });
  const fields = form?.sections.flatMap((s) => s.fields) || [];
  return (
    <aside className="drawer" aria-label={`Response from ${r.name}`}>
      <header><h2>{r.name}</h2><button className="btn plain" onClick={onClose}>Close</button></header>
      <p className="hint">{[r.email, r.enrollment, r.phone].filter(Boolean).join("  |  ")}</p>
      {editing ? <Correct base={base} r={r} form={form} done={() => { setEditing(false); d.reload(); reload(); }} /> : role !== "reviewer" && <button className="btn" onClick={() => setEditing(true)}>Correct details</button>}
      <dl>
        {fields.filter((f) => r.answers[f.id] !== undefined).map((f) => (
          <div key={f.id}><dt>{f.label}</dt><dd>{f.type === "url" ? <a href={answerText(r.answers[f.id])} rel="noreferrer noopener" target="_blank">{answerText(r.answers[f.id])}</a> : answerText(r.answers[f.id])}</dd></div>
        ))}
      </dl>
      {d.data?.files.map((f: any) => <a key={f.id} className="btn" href={`/api${base}/files/${f.id}`}>Download {f.name}</a>)}
      <form onSubmit={(e) => { e.preventDefault(); run(async () => { await api("PUT", `${base}/responses/${r.id}/review`, review); await d.reload(); await reload(); }, "Review saved"); }}>
        <h3>Your review</h3>
        {rubric.map((c) => (
          <Labeled key={c.name} label={`${c.name} (out of ${c.max})`}>{(id) => <input id={id} type="number" min={0} max={c.max} value={review.scores[c.name] ?? ""} onChange={(e) => { const scores = { ...review.scores }; if (e.target.value === "") delete scores[c.name]; else scores[c.name] = Number(e.target.value); setDraft({ ...review, scores }); }} />}</Labeled>
        ))}
        <fieldset className="field"><legend>Recommendation</legend>
          <div className="picks">{["yes", "maybe", "no"].map((v) => <label key={v} className="pick"><input type="radio" name="rec" checked={review.recommend === v} onChange={() => setDraft({ ...review, recommend: v })} /><span>{v}</span></label>)}</div>
        </fieldset>
        <Labeled label="Note">{(id) => <textarea id={id} rows={3} value={review.note} onChange={(e) => setDraft({ ...review, note: e.target.value })} />}</Labeled>
        <button className="btn go" disabled={busy}>Save review</button>
      </form>
      {d.data?.reviews.filter((v: any) => v !== mine).map((v: any) => <p key={v.user_id} className="note"><b>{v.email}</b>: {Math.round(v.total)} {v.recommend} {v.note}</p>)}
      {d.data?.history.length > 0 && (
        <><h3>History</h3><ol className="history">{d.data.history.map((h: any, i: number) => <li key={i}><time>{when(h.at)}</time> {STATE_WORD[h.what] || h.what} <span className="hint">by {h.actor}{h.note && `, ${h.note}`}</span></li>)}</ol></>
      )}
      {role !== "reviewer" && <button className="btn plain danger" onClick={() => confirm(`Erase everything about ${r.name}? This cannot be undone.`) && run(async () => { await api("DELETE", `${base}/responses/${r.id}`); onClose(); await reload(); }, "Erased")}>Erase this person's data</button>}
    </aside>
  );
}

function Correct({ base, r, form, done }: { base: string; r: Resp; form?: Form; done: () => void }) {
  const [v, setV] = useState({ name: r.name, enrollment: r.enrollment, phone: r.phone, answers: r.answers, reason: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const { run, busy } = useAct();
  // Uploaded files stay as they are; only typed answers can be corrected.
  const typed = { sections: (form?.sections || []).map((s) => ({ ...s, fields: s.fields.filter((f) => f.type !== "file") })) };
  return (
    <form onSubmit={(e) => { e.preventDefault(); run(async () => {
      try { await api("PUT", `${base}/responses/${r.id}`, v); } catch (err: any) { setErrors(err.fields || {}); throw err; }
      done();
    }, "Corrected"); }}>
      <Labeled label="Name">{(id) => <input id={id} required value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} />}</Labeled>
      <Labeled label="Enrollment number">{(id) => <input id={id} value={v.enrollment} onChange={(e) => setV({ ...v, enrollment: e.target.value })} />}</Labeled>
      <Labeled label="Phone" error={errors.phone}>{(id) => <input id={id} type="tel" value={v.phone} onChange={(e) => setV({ ...v, phone: e.target.value })} />}</Labeled>
      <FormFields form={typed} answers={v.answers} errors={errors} onAnswer={(id, x) => setV((s) => ({ ...s, answers: { ...s.answers, [id]: x } }))} />
      <Labeled label="Reason" hint="Kept in the history and the audit log.">{(id, d) => <input id={id} aria-describedby={d} required maxLength={300} value={v.reason} onChange={(e) => setV({ ...v, reason: e.target.value })} />}</Labeled>
      <div className="actions"><button className="btn go" disabled={busy}>Save correction</button><button type="button" className="btn plain" onClick={done}>Keep as it was</button></div>
    </form>
  );
}
