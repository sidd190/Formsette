import { Empty } from "../ui";
import QRCode from "qrcode";
import { useEffect, useState } from "react";
import { useLoad, when } from "../lib/api";
import { Banner } from "./Public";

export function Poster({ org, id }: { org: string; id: string }) {
  const { data: ev, error } = useLoad(`/orgs/${org}/events/${id}`);
  const [qr, setQr] = useState("");
  const url = ev ? `${location.origin}/e/${ev.slug}` : "";
  useEffect(() => { if (url) QRCode.toDataURL(url, { margin: 1, width: 900 }).then(setQr); }, [url]);
  if (!ev) return <Empty>{error?.message || "Loading"}</Empty>;
  return (
    <main className="poster">
      <button className="btn noprint" onClick={() => print()}>Print</button>
      <Banner title={ev.title} meta={[when(ev.startsAt), ev.venue]} />
      {qr && <img src={qr} alt={`QR code for ${url}`} />}
      <p className="scrawl">Scan to register</p>
      <p>{url}</p>
    </main>
  );
}

export function Sheet({ org, id }: { org: string; id: string }) {
  const base = `/orgs/${org}/events/${id}`;
  const ev = useLoad(base);
  const list = useLoad(base + "/attendance");
  if (!ev.data || !list.data) return <Empty>{ev.error?.message || list.error?.message || "Loading"}</Empty>;
  const people = [...list.data.attendees].sort((a: any, b: any) => (a.enrollment || a.name).localeCompare(b.enrollment || b.name));
  return (
    <main className="signsheet">
      <button className="btn noprint" onClick={() => print()}>Print</button>
      <div className="table-wrap" role="region" aria-label="Attendance sheet" tabIndex={0}><table>
        <thead>
          <tr><th colSpan={5}><h1>{ev.data.settings.sheetTitle || ev.data.title}</h1><p>{[when(ev.data.startsAt), ev.data.venue].filter(Boolean).join(", ")}</p></th></tr>
          <tr><th>S. No.</th><th>Name</th><th>Enrollment No.</th><th>Present</th><th>Signature</th></tr>
        </thead>
        <tbody>{people.map((a: any, i: number) => <tr key={a.id}><td>{i + 1}</td><td>{a.name}</td><td>{a.enrollment}</td><td>{a.counted ? "P" : ""}</td><td /></tr>)}</tbody>
      </table></div>
      <div className="signs"><p>Event coordinator</p><p>Faculty coordinator</p></div>
    </main>
  );
}
