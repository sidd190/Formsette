import { useState } from "react";
import { api, clock, useLoad } from "../lib/api";
import { Dialog, Gate, Labeled, useAct } from "../ui";
import type { TabProps } from "./Event";

export default function Attendance({ base, org, event }: TabProps) {
  const list = useLoad(base + "/attendance", 10000);
  const [q, setQ] = useState("");
  const [only, setOnly] = useState("");
  const [fix, setFix] = useState<any>();
  const [override, setOverride] = useState("present");
  const [reason, setReason] = useState("");
  const { run, busy } = useAct();
  const all: any[] = list.data?.attendees || [];
  const shown = all.filter((a) => (!only || String(a.counted) === only) && (a.name + a.enrollment).toLowerCase().includes(q.toLowerCase()));
  return (
    <Gate error={list.error} loading={!list.data}>
      <div className="filters">
        <Labeled label="Search">{(id) => <input id={id} type="search" value={q} onChange={(e) => setQ(e.target.value)} />}</Labeled>
        <Labeled label="Show">{(id) => <select id={id} value={only} onChange={(e) => setOnly(e.target.value)}><option value="">Everyone expected</option><option value="true">Counted</option><option value="false">Not counted</option></select>}</Labeled>
        <p className="tally"><b>{all.filter((a) => a.counted).length}</b> of {all.length} count</p>
      </div>
      <div className="actions">
        <a className="btn go" href={`/api${base}/export?scope=attendance&format=xlsx`}>Club hours, XLSX</a>
        <a className="btn" href={`/api${base}/export?scope=attendance&format=csv`}>CSV</a>
        <a className="btn" href={`/print/sheet/${org}/${event.id}`}>Signature sheet</a>
        <a className="btn plain" href={`/api${base}/export?scope=responses&format=xlsx`}>All responses, XLSX</a>
      </div>
      <p className="hint">Choose the export columns under Settings. Check them against the format your college asks for.</p>
      {shown.length === 0 ? <p className="empty">Nobody to show. People appear here once they are confirmed or checked in.</p> : (
        <div className="table-wrap" role="region" aria-label="Table" tabIndex={0}><table>
          <thead><tr><th>Person</th><th>In</th><th>Out</th><th>Gate</th><th>Counts</th><th></th></tr></thead>
          <tbody>{shown.map((a) => (
            <tr key={a.id}>
              <td><b>{a.name}</b><small>{a.enrollment}</small></td>
              <td className="num">{clock(a.inAt)}</td><td className="num">{clock(a.outAt)}</td><td>{a.gate}</td>
              <td>{a.counted ? <span className="tag accepted">Yes</span> : <span className="tag rejected">{a.why}</span>}{a.override && <small>corrected: {a.reason}</small>}</td>
              <td><button className="btn plain" onClick={() => { setFix(a); setOverride(a.counted ? "absent" : "present"); setReason(""); }}>Correct</button></td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
      {fix && (
        <Dialog title={`Correct ${fix.name}`} onClose={() => setFix(undefined)}>
          <form onSubmit={(e) => { e.preventDefault(); run(async () => { await api("PUT", `${base}/attendance/${fix.id}`, { override, reason }); setFix(undefined); await list.reload(); }, "Corrected"); }}>
            <Labeled label="Mark as">{(id) => <select id={id} value={override} onChange={(e) => setOverride(e.target.value)}><option value="present">Present</option><option value="absent">Absent</option><option value="">Back to what the scans say</option></select>}</Labeled>
            <Labeled label="Reason" hint="Kept in the audit log.">{(id) => <input id={id} required value={reason} onChange={(e) => setReason(e.target.value)} />}</Labeled>
            <button className="btn go" disabled={busy}>Save correction</button>
          </form>
        </Dialog>
      )}
    </Gate>
  );
}
