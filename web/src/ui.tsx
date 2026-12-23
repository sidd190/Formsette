import { createContext, useContext, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Link } from "wouter";
import { ApiError } from "./lib/api";

const Say = createContext<(msg: string) => void>(() => {});
export const useSay = () => useContext(Say);

export function Toaster({ children }: { children: ReactNode }) {
  const [msg, setMsg] = useState("");
  const t = useRef<number>(undefined);
  const say = useRef((m: string) => {
    setMsg(m);
    clearTimeout(t.current);
    t.current = window.setTimeout(() => setMsg(""), 4500);
  }).current;
  return (
    <Say.Provider value={say}>
      {children}
      <div className="toast" role="status" data-on={!!msg} onClick={() => setMsg("")}>{msg}</div>
    </Say.Provider>
  );
}

/** Run an action, showing its failure or a confirmation line. */
export function useAct() {
  const say = useSay();
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<unknown>, done?: string) => {
    setBusy(true);
    say(""); // a result belongs to this attempt, not the last one
    try {
      await fn();
      if (done) say(done);
      return true;
    } catch (e) {
      say((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { run, busy };
}

export function Labeled({ label, hint, error, children }: { label: ReactNode; hint?: ReactNode; error?: string; children: (id: string, describedBy?: string) => ReactNode }) {
  const id = useId();
  const described = error || hint ? id + "-d" : undefined;
  return (
    <div className="field" data-bad={!!error}>
      <label htmlFor={id}>{label}</label>
      {children(id, described)}
      {(error || hint) && <p id={described} className={error ? "err" : "hint"}>{error || hint}</p>}
    </div>
  );
}

export function Check({ label, checked, onChange, hint }: { label: ReactNode; checked: boolean; onChange: (v: boolean) => void; hint?: string }) {
  return (
    <label className="check">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>{label}{hint && <small>{hint}</small>}</span>
    </label>
  );
}

export function Gate({ error, loading, children }: { error?: ApiError; loading: boolean; children: ReactNode }) {
  if (error?.status === 401) return <p className="empty">Your session ended. <Link href="/login">Sign in again</Link>.</p>;
  if (error && loading) return <p className="empty" role="alert">{error.message}</p>;
  if (loading) return <p className="empty" aria-busy="true">Loading</p>;
  return <>{children}</>;
}

export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog ref={ref} onClose={onClose} aria-label={title}>
      <header>
        <h2>{title}</h2>
        <button className="btn plain" onClick={() => ref.current?.close()}>Close</button>
      </header>
      {children}
    </dialog>
  );
}

export const STATE_WORD: Record<string, string> = { submitted: "In the list", waitlisted: "Waitlist", shortlisted: "Shortlisted", accepted: "Confirmed", rejected: "Not selected", cancelled: "Cancelled" };
export const Tag = ({ state }: { state: string }) => <span className={"tag " + state}>{STATE_WORD[state] || state}</span>;
