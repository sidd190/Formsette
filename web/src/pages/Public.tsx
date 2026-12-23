import { useState } from "react";
import { Link } from "wouter";
import { api, ApiError, useLoad, when } from "../lib/api";
import { FormFields } from "../FormFields";
import { newOpID } from "../lib/gate";
import type { Answers } from "../lib/form";
import { Labeled, useSay } from "../ui";

export function Banner({ title, meta, org }: { title: string; meta: string[]; org?: string }) {
  return (
    <header className="flex-banner">
      {["tl", "tr", "bl", "br"].map((c) => <i key={c} className={"eyelet " + c} aria-hidden="true" />)}
      <h1>{title}</h1>
      <p>{meta.filter(Boolean).map((m) => <span key={m}>{m}</span>)}</p>
      {org && <p className="by">{org}</p>}
    </header>
  );
}

export default function Public({ slug }: { slug: string }) {
  const { data: ev, error } = useLoad(`/public/events/${slug}`);
  const say = useSay();
  const draftKey = "fs.draft." + slug;
  // A half-filled form survives a dropped connection or a closed tab.
  const [state, setState] = useState<{ name: string; email: string; enrollment: string; phone: string; answers: Answers; key: string }>(() => {
    const empty = { name: "", email: "", enrollment: "", phone: "", answers: {}, key: newOpID() };
    try { return { ...empty, ...JSON.parse(localStorage.getItem(draftKey) || "{}") }; } catch { return empty; }
  });
  const [files, setFiles] = useState<Record<string, File>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [done, setDone] = useState<{ state: string; token: string }>();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const set = (patch: Partial<typeof state>) => setState((s) => {
    const next = { ...s, ...patch };
    localStorage.setItem(draftKey, JSON.stringify(next));
    return next;
  });

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setProblem("");
    const data = { name: state.name, email: state.email, enrollment: state.enrollment, phone: state.phone, answers: state.answers, idempotencyKey: state.key };
    let body: any = data;
    if (Object.values(files).some(Boolean)) {
      body = new FormData();
      body.append("data", JSON.stringify(data));
      for (const [id, f] of Object.entries(files)) if (f) body.append(id, f);
    }
    try {
      say("");
      const res = await api("POST", `/public/events/${slug}/register`, body);
      localStorage.removeItem(draftKey);
      setDone(res);
      scrollTo(0, 0);
    } catch (err) {
      const a = err as ApiError;
      setErrors(a.fields);
      setProblem(a.status === 0 ? "No connection. Your answers are kept on this phone; press the button again when you are back." : a.message);
      say(a.message);
      setTimeout(() => document.querySelector<HTMLElement>('[data-bad="true"] input, [data-bad="true"] textarea, [data-bad="true"] select')?.focus());
    } finally {
      setBusy(false);
    }
  };

  if (error) return <main className="night-page"><p className="empty">{error.status === 404 ? "This event does not exist or is not open yet." : error.message}</p></main>;
  if (!ev) return <p className="empty" aria-busy="true">Loading</p>;
  return (
    <main className="night-page">
      <Banner title={ev.title} org={ev.org} meta={[when(ev.startsAt), ev.venue]} />
      <div className="sheet">
        {done ? (
          <div className="done" role="status">
            <h2>{done.state === "waitlisted" ? "You are on the waitlist" : done.state === "accepted" ? "Your place is confirmed" : "You are on the list"}</h2>
            <p>{done.state === "accepted" ? "Open your ticket now and keep the link." : done.state === "waitlisted" ? "We will mail you if a place opens." : "The organizers will write once they have gone through everyone."}</p>
            <a className="btn go" href={`/r#${done.token}`}>Open my registration</a>
            <p className="hint">This link is yours. Anyone who has it can change your registration.</p>
          </div>
        ) : (
          <>
            {ev.description && <p className="lede pre">{ev.description}</p>}
            <p className="hint">{[ev.seatsLeft >= 0 && `${ev.seatsLeft} seats left`, ev.deadline && `Closes ${when(ev.deadline)}`].filter(Boolean).join(". ")}</p>
            {!ev.open ? <p className="note">Registration is closed.</p> : (
              <form onSubmit={submit} noValidate>
                <Labeled label="Your name" error={errors.name}>{(id) => <input id={id} autoComplete="name" value={state.name} onChange={(e) => set({ name: e.target.value })} />}</Labeled>
                <Labeled label="Email" error={errors.email} hint="Your ticket goes here.">{(id, d) => <input id={id} aria-describedby={d} type="email" autoComplete="email" value={state.email} onChange={(e) => set({ email: e.target.value })} />}</Labeled>
                <div className="inline">
                  <Labeled label="Enrollment number" error={errors.enrollment}>{(id) => <input id={id} value={state.enrollment} onChange={(e) => set({ enrollment: e.target.value })} />}</Labeled>
                  <Labeled label="Phone" error={errors.phone}>{(id) => <input id={id} type="tel" autoComplete="tel" value={state.phone} onChange={(e) => set({ phone: e.target.value })} />}</Labeled>
                </div>
                <FormFields form={ev.form} answers={state.answers} errors={errors} files={files}
                  onAnswer={(id, v) => set({ answers: { ...state.answers, [id]: v } })} onFile={(id, f) => setFiles((x) => ({ ...x, [id]: f! }))} />
                {problem && <p className="err" role="alert">{problem}</p>}
                <button className="btn go big" disabled={busy}>{busy ? "Sending" : "Register"}</button>
                <p className="hint">{ev.org} sees what you enter here. You can change, download or delete it from your link.</p>
              </form>
            )}
          </>
        )}
      </div>
      <footer className="foot"><Link href="/">Runs on Formsette</Link></footer>
    </main>
  );
}
