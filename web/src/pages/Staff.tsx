// Organization list, and one organization: its events, people and integrations.
import { useState } from "react";
import { Link, useLocation } from "wouter";
import { api, useLoad, when, fromInput } from "../lib/api";
import { Check, Dialog, Gate, Labeled, useAct, Empty, Title } from "../ui";
import { Top } from "./Top";

export default function Staff({ org }: { org?: string }) {
  const me = useLoad("/me");
  const [, go] = useLocation();
  if (me.data && !me.data.user) {
    queueMicrotask(() => go("/login"));
    return null;
  }
  return (
    <>
      <Top me={me.data} />
      <main className="page">
        <Gate error={me.error} loading={!me.data}>
          {me.data?.user && (org ? <Org id={org} /> : <Orgs me={me.data} reload={me.reload} />)}
        </Gate>
      </main>
    </>
  );
}

function Orgs({ me, reload }: { me: any; reload: () => void }) {
  const { run, busy } = useAct();
  const [name, setName] = useState("");
  const [pw, setPw] = useState("");
  return (
    <>
      <Title>Your clubs</Title>
      <h1>Your clubs and cells</h1>
      {me.orgs.length === 0 && <Empty>{me.user.instanceAdmin ? "Create the first one below." : "Nobody has added you to an organization yet. Ask its owner."}</Empty>}
      <ul className="rows">
        {me.orgs.map((o: any) => (
          <li key={o.id}><Link href={`/app/o/${o.id}`} className="row"><b>{o.name}</b><span>{o.role}</span></Link></li>
        ))}
      </ul>
      {me.user.instanceAdmin && (
        <form className="inline" onSubmit={(e) => { e.preventDefault(); run(async () => { await api("POST", "/orgs", { name }); setName(""); reload(); }, "Organization created"); }}>
          <Labeled label="New organization">{(id) => <input id={id} required value={name} onChange={(e) => setName(e.target.value)} placeholder="Robotics Club, USAR" />}</Labeled>
          <button className="btn go" disabled={busy}>Create</button>
        </form>
      )}
      <details>
        <summary>Your account: {me.user.email}</summary>
        <form className="inline" onSubmit={(e) => { e.preventDefault(); run(async () => { await api("POST", "/me", { name: me.user.name, password: pw }); setPw(""); }, "Password saved"); }}>
          <Labeled label={me.user.hasPassword ? "New password" : "Set a password"} hint="At least 10 characters.">
            {(id, d) => <input id={id} aria-describedby={d} type="password" autoComplete="new-password" minLength={10} required value={pw} onChange={(e) => setPw(e.target.value)} />}
          </Labeled>
          <button className="btn" disabled={busy}>Save password</button>
        </form>
        <button className="btn plain" onClick={() => run(async () => { await api("POST", "/auth/logout"); location.assign("/"); })}>Sign out</button>
      </details>
    </>
  );
}

function Org({ id }: { id: string }) {
  const org = useLoad(`/orgs/${id}`);
  const events = useLoad(`/orgs/${id}/events`);
  const [adding, setAdding] = useState(false);
  const role: string = org.data?.role || "";
  const edit = ["owner", "admin", "organizer"].includes(role);
  return (
    <Gate error={org.error || events.error} loading={!org.data || !events.data}>
      <div className="head">
        <Title>{org.data?.name}</Title>
      <h1>{org.data?.name}</h1>
        {edit && <button className="btn go" onClick={() => setAdding(true)}>New event</button>}
      </div>
      {org.data && <p className="hint"><Link href={`/c/${org.data.slug}`}>Public club page</Link>: published events, to share with students.</p>}
      {events.data?.events.length === 0 && <Empty>No events yet. {edit ? "Start one and build its form." : "An organizer has to create one."}</Empty>}
      <ul className="rows">
        {events.data?.events.map((e: any) => (
          <li key={e.id}>
            <Link href={role === "volunteer" ? `/scan/${id}/${e.id}` : `/app/o/${id}/e/${e.id}/${edit ? "form" : "responses"}`} className="row event">
              <b>{e.title}</b>
              <span>{e.starts_at ? when(e.starts_at) : "No date yet"}</span>
              <span className={"tag " + e.status}>{e.status}</span>
              <span className="num">{e.registrations} registered{e.arrived ? `, ${e.arrived} in` : ""}</span>
            </Link>
          </li>
        ))}
      </ul>
      {(role === "owner" || role === "admin") && <Admin id={id} events={events.data?.events || []} isOwner={role === "owner"} />}
      {adding && <NewEvent org={id} onClose={() => setAdding(false)} />}
    </Gate>
  );
}

function NewEvent({ org, onClose }: { org: string; onClose: () => void }) {
  const [title, setTitle] = useState("");
  const [starts, setStarts] = useState("");
  const [, go] = useLocation();
  const { run, busy } = useAct();
  return (
    <Dialog title="New event" onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); run(async () => { const r = await api("POST", `/orgs/${org}/events`, { title, startsAt: fromInput(starts) }); go(`/app/o/${org}/e/${r.id}/form`); }); }}>
        <Labeled label="Name of the event">{(i) => <input id={i} required value={title} onChange={(e) => setTitle(e.target.value)} />}</Labeled>
        <Labeled label="Starts">{(i) => <input id={i} type="datetime-local" value={starts} onChange={(e) => setStarts(e.target.value)} />}</Labeled>
        <button className="btn go" disabled={busy}>Create draft</button>
      </form>
    </Dialog>
  );
}

function Admin({ id, events, isOwner }: { id: string; events: any[]; isOwner: boolean }) {
  const base = `/orgs/${id}`;
  const members = useLoad(base + "/members");
  const hooks = useLoad(base + "/webhooks");
  const tokens = useLoad(base + "/tokens");
  const [log, setLog] = useState(false);
  const audit = useLoad(log ? base + "/audit" : null);
  const { run, busy } = useAct();
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("volunteer");
  const [scoped, setScoped] = useState<string[]>([]);
  const [url, setUrl] = useState("");
  const [tname, setTname] = useState("");
  const [secret, setSecret] = useState("");
  const roles = isOwner ? ["owner", "admin", "organizer", "reviewer", "volunteer"] : ["organizer", "reviewer", "volunteer"];
  return (
    <>
      <details open>
        <summary>People</summary>
        <ul className="rows tight">
          {members.data?.members.map((m: any) => (
            <li key={m.id} className="row">
              <b>{m.email}</b><span>{m.role}{m.events ? `, ${m.events.split(",").length} event only` : ""}</span>
              <button className="btn plain" onClick={() => confirm(`Remove ${m.email}?`) && run(async () => { await api("DELETE", `${base}/members/${m.id}`); members.reload(); })}>Remove</button>
            </li>
          ))}
        </ul>
        <form className="inline" onSubmit={(e) => { e.preventDefault(); run(async () => { await api("PUT", base + "/members", { email, role, events: role === "reviewer" || role === "volunteer" ? scoped : [] }); setEmail(""); members.reload(); }, "Saved. New people get a sign-in mail."); }}>
          <Labeled label="Email">{(i) => <input id={i} type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />}</Labeled>
          <Labeled label="Role">{(i) => <select id={i} value={role} onChange={(e) => setRole(e.target.value)}>{roles.map((r) => <option key={r}>{r}</option>)}</select>}</Labeled>
          <button className="btn" disabled={busy}>Add or change</button>
          {(role === "reviewer" || role === "volunteer") && events.length > 0 && (
            <fieldset className="field wide"><legend>Only these events (none ticked means all)</legend>
              {events.map((ev) => <Check key={ev.id} label={ev.title} checked={scoped.includes(ev.id)} onChange={(v) => setScoped(v ? [...scoped, ev.id] : scoped.filter((x) => x !== ev.id))} />)}
            </fieldset>
          )}
        </form>
      </details>
      <details>
        <summary>Webhooks and API tokens</summary>
        {secret && <p className="note">Copy this now, it is not shown again: <code>{secret}</code></p>}
        <ul className="rows tight">
          {hooks.data?.webhooks.map((h: any) => (
            <li key={h.id} className="row"><b>{h.url}</b><span>{h.last_error || "no errors"}</span>
              <button className="btn plain" onClick={() => run(async () => { await api("DELETE", `${base}/webhooks/${h.id}`); hooks.reload(); })}>Delete</button></li>
          ))}
          {tokens.data?.tokens.map((t: any) => (
            <li key={t.id} className="row"><b>{t.name}</b><span>token for {t.email}</span>
              <button className="btn plain" onClick={() => run(async () => { await api("DELETE", `${base}/tokens/${t.id}`); tokens.reload(); })}>Revoke</button></li>
          ))}
        </ul>
        <form className="inline" onSubmit={(e) => { e.preventDefault(); run(async () => { setSecret((await api("POST", base + "/webhooks", { url })).secret); setUrl(""); hooks.reload(); }); }}>
          <Labeled label="Webhook address">{(i) => <input id={i} type="url" required value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" />}</Labeled>
          <button className="btn" disabled={busy}>Add webhook</button>
        </form>
        <form className="inline" onSubmit={(e) => { e.preventDefault(); run(async () => { setSecret((await api("POST", base + "/tokens", { name: tname })).token); setTname(""); tokens.reload(); }); }}>
          <Labeled label="Token name">{(i) => <input id={i} required value={tname} onChange={(e) => setTname(e.target.value)} />}</Labeled>
          <button className="btn" disabled={busy}>Create token</button>
        </form>
        <p><Link href="/api-docs">API reference</Link></p>
      </details>
      <details onToggle={(e) => setLog(e.currentTarget.open)}>
        <summary>Audit log</summary>
        <ul className="rows tight">
          {audit.data?.audit.map((a: any, i: number) => <li key={i} className="row"><b>{a.action}</b><span>{a.actor}</span><span>{a.detail}</span><span>{when(a.at)}</span></li>)}
        </ul>
      </details>
    </>
  );
}
