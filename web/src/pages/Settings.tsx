import { useState } from "react";
import { useLocation } from "wouter";
import { api, fromInput, toInput } from "../lib/api";
import { Check, Labeled, useAct } from "../ui";
import type { TabProps } from "./Event";

const KEYS: [string, string][] = [["sno", "Serial number"], ["name", "Name"], ["enrollment", "Enrollment number"], ["email", "Email"], ["phone", "Phone"], ["state", "State"], ["rsvp", "RSVP"], ["in", "Checked in"], ["out", "Checked out"], ["gate", "Gate"], ["counted", "Counted"], ["hours", "Hours"], ["walkin", "Walk-in"]];
const DEFAULT_COLUMNS = [["sno", "S. No."], ["name", "Name"], ["enrollment", "Enrollment No."], ["email", "Email"], ["in", "Checked in"], ["hours", "Hours"]].map(([key, header]) => ({ key, header }));

export default function Settings({ base, org, event, reload, role }: TabProps) {
  const [e, setE] = useState(() => ({ ...event, settings: { ...event.settings, attendance: { ...event.settings.attendance }, rubric: event.settings.rubric || [], columns: event.settings.columns?.length ? event.settings.columns : DEFAULT_COLUMNS } }));
  const [, go] = useLocation();
  const { run, busy } = useAct();
  const set = (patch: any) => setE((x) => ({ ...x, ...patch }));
  const opt = (patch: any) => setE((x) => ({ ...x, settings: { ...x.settings, ...patch } }));
  const rule = (patch: any) => opt({ attendance: { ...e.settings.attendance, ...patch } });
  const s = e.settings;
  const save = (status = e.status) =>
    run(async () => {
      const { title, description, venue, startsAt, endsAt, deadline, capacity, settings } = e;
      await api("PUT", base, { title, description, venue, startsAt, endsAt, deadline, capacity, settings, status });
      set({ status });
      reload();
    }, status === e.status ? "Saved" : `Event is now ${status}`);
  const num = (label: string, value: number, on: (n: number) => void, hint?: string) => (
    <Labeled label={label} hint={hint}>{(id) => <input id={id} type="number" min={0} step="any" value={value} onChange={(ev) => on(Number(ev.target.value))} />}</Labeled>
  );
  const date = (label: string, value: number, on: (n: number) => void) => (
    <Labeled label={label}>{(id) => <input id={id} type="datetime-local" value={toInput(value)} onChange={(ev) => on(fromInput(ev.target.value))} />}</Labeled>
  );
  const fields = event.draft.sections.flatMap((x) => x.fields);

  return (
    <form className="settings" onSubmit={(ev) => { ev.preventDefault(); save(); }}>
      <div className="actions">
        {e.status !== "published" && <button type="button" className="btn go" disabled={busy} onClick={() => save("published")}>Publish event</button>}
        {e.status === "published" && <button type="button" className="btn" disabled={busy} onClick={() => save("closed")}>Close registration</button>}
        <button className="btn" disabled={busy}>Save changes</button>
        <a className="btn plain" href={`/print/poster/${org}/${event.id}`}>QR poster</a>
      </div>
      <h2>The event</h2>
      <Labeled label="Name">{(id) => <input id={id} required value={e.title} onChange={(ev) => set({ title: ev.target.value })} />}</Labeled>
      <Labeled label="Description">{(id) => <textarea id={id} rows={4} value={e.description} onChange={(ev) => set({ description: ev.target.value })} />}</Labeled>
      <Labeled label="Venue">{(id) => <input id={id} value={e.venue} onChange={(ev) => set({ venue: ev.target.value })} />}</Labeled>
      <div className="inline">
        {date("Starts", e.startsAt, (startsAt) => set({ startsAt }))}
        {date("Ends", e.endsAt, (endsAt) => set({ endsAt }))}
        {date("Registration closes", e.deadline, (deadline) => set({ deadline }))}
        {num("Seats (0 for no limit)", e.capacity, (capacity) => set({ capacity }))}
      </div>
      <h2>Who gets in</h2>
      <Check label="Shortlist before confirming" hint="Off means every registration is confirmed at once." checked={s.shortlisting} onChange={(shortlisting) => opt({ shortlisting })} />
      <Check label="Keep a waitlist when full" checked={s.waitlist} onChange={(waitlist) => opt({ waitlist })} />
      <Check label="Ask confirmed people whether they are coming" checked={s.rsvp} onChange={(rsvp) => opt({ rsvp })} />
      <Check label="Allow walk-ins at the door" checked={s.walkIns} onChange={(walkIns) => opt({ walkIns })} />
      <Labeled label="Ticket" hint="Changing codes make forwarded screenshots useless. A printed code then asks the volunteer to check ID.">
        {(id) => <select id={id} value={s.ticketMode} onChange={(ev) => opt({ ticketMode: ev.target.value })}><option value="rotating">Code changes every 30 seconds</option><option value="static">Fixed code</option></select>}
      </Labeled>
      <h2>Review</h2>
      <Check label="Blind review" hint="Reviewers see answers without names, contacts or files." checked={s.blindReview} onChange={(blindReview) => opt({ blindReview })} />
      {s.rubric.map((c: any, i: number) => (
        <div className="inline" key={i}>
          <Labeled label="Criterion">{(id) => <input id={id} required value={c.name} onChange={(ev) => opt({ rubric: s.rubric.map((x: any, j: number) => (j === i ? { ...x, name: ev.target.value } : x)) })} />}</Labeled>
          {num("Out of", c.max, (max) => opt({ rubric: s.rubric.map((x: any, j: number) => (j === i ? { ...x, max } : x)) }))}
          <button type="button" className="btn plain" onClick={() => opt({ rubric: s.rubric.filter((_: any, j: number) => j !== i) })}>Remove</button>
        </div>
      ))}
      <button type="button" className="btn" onClick={() => opt({ rubric: [...s.rubric, { name: "", max: 10 }] })}>Add a criterion</button>
      <h2>What counts as attending</h2>
      <div className="inline">
        {num("Gate opens, minutes before", s.attendance.opensBefore, (opensBefore) => rule({ opensBefore }))}
        {num("Last entry, minutes after start", s.attendance.closesAfter, (closesAfter) => rule({ closesAfter }), "0 means no time limit.")}
        {num("Hours credited", s.attendance.hours, (hours) => rule({ hours }))}
      </div>
      <Check label="People must check out too" checked={s.attendance.requireCheckout} onChange={(requireCheckout) => rule({ requireCheckout })} />
      {s.attendance.requireCheckout && num("Minimum minutes inside", s.attendance.minMinutes, (minMinutes) => rule({ minMinutes }))}
      <h2>Export and sheet</h2>
      <Labeled label="Sheet heading">{(id) => <input id={id} value={s.sheetTitle || ""} placeholder={event.title} onChange={(ev) => opt({ sheetTitle: ev.target.value })} />}</Labeled>
      {s.columns.map((c: any, i: number) => {
        const change = (patch: any) => opt({ columns: s.columns.map((x: any, j: number) => (j === i ? { ...x, ...patch } : x)) });
        const up = () => { const next = [...s.columns]; [next[i - 1], next[i]] = [next[i], next[i - 1]]; opt({ columns: next }); };
        return (
          <div className="inline" key={i}>
            <Labeled label="Column heading">{(id) => <input id={id} value={c.header} onChange={(ev) => change({ header: ev.target.value })} />}</Labeled>
            <Labeled label="Filled with">{(id) => <select id={id} value={c.key} onChange={(ev) => change({ key: ev.target.value })}>{KEYS.map(([v, n]) => <option key={v} value={v}>{n}</option>)}{fields.map((f) => <option key={f.id} value={"answer:" + f.id}>Answer: {f.label}</option>)}</select>}</Labeled>
            <button type="button" className="btn plain" disabled={i === 0} onClick={up}>Move up</button>
            <button type="button" className="btn plain" onClick={() => opt({ columns: s.columns.filter((_: any, j: number) => j !== i) })}>Remove</button>
          </div>
        );
      })}
      <button type="button" className="btn" onClick={() => opt({ columns: [...s.columns, { key: "name", header: "" }] })}>Add a column</button>
      <h2>Data</h2>
      {num("Erase personal details this many days after the event", s.retentionDays, (retentionDays) => opt({ retentionDays }), "0 keeps them. Export what you need first.")}
      <div className="actions">
        <button className="btn go" disabled={busy}>Save changes</button>
        {(role === "owner" || role === "admin") && <button type="button" className="btn" onClick={() => run(async () => { const o = await api("GET", `/orgs/${org}`); await api("PUT", `/orgs/${org}`, { name: o.name, defaults: s }); }, "New events will start with these settings")}>Use as default for new events</button>}
        <button type="button" className="btn plain danger" onClick={() => confirm("Delete this event with every response and attendance record?") && run(async () => { await api("DELETE", base); go(`/app/o/${org}`); })}>Delete event</button>
      </div>
    </form>
  );
}
