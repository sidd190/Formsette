import { useEffect, useState } from "react";
import { useLocation, Link } from "wouter";
import { api, useLoad } from "../lib/api";
import { PersonMark } from "../PersonMark";
import { Labeled, useAct, Title } from "../ui";
import { Campus } from "../Scenes";

export default function Login() {
  const [, go] = useLocation();
  const { data: me } = useLoad("/me");
  const { run, busy } = useAct();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [sent, setSent] = useState("");
  const [token] = useState(() => location.hash.slice(1));

  useEffect(() => {
    if (token) history.replaceState(null, "", "/login"); // keep the one-time token out of history
  }, [token]);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    run(async () => {
      if (password) {
        await api("POST", "/auth/login", { email, password });
        go("/app");
      } else {
        await api("POST", "/auth/link", { email });
        setSent(email);
      }
    });
  };

  return (
    <Campus mid>
      <Link href="/" className="wordmark">Formsette</Link>
      <div className="over" aria-hidden="true">{["asha", "ravi", "meera", "imran", "farah", "you2"].map((id) => <PersonMark key={id} id={id} />)}</div>
      <div className="sheet narrow">
        {token ? (
          <>
            <h1>One tap and you are in</h1>
            <p>This link works once.</p>
            <button className="btn go" disabled={busy} onClick={() => run(async () => { await api("POST", "/auth/use", { token }); go("/app"); })}>Sign in</button>
          </>
        ) : sent ? (
          <>
            <h1>Check your mail</h1>
            <p>If {sent} has an account, a sign-in link is on its way.</p>
            {!me?.mail && <p className="note">This server has no mail set up. Its operator can print a link with <code>formsette login-link {sent}</code>.</p>}
            <button className="btn plain" onClick={() => setSent("")}>Use another address</button>
          </>
        ) : (
          <form onSubmit={submit}>
            <Title>Sign in</Title>
      <h1>Organizer sign in</h1>
            <Labeled label="Email">{(id) => <input id={id} type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />}</Labeled>
            <Labeled label="Password" hint="Leave empty to get a sign-in link by mail. Also how you recover a lost password.">
              {(id, d) => <input id={id} aria-describedby={d} type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />}
            </Labeled>
            <button className="btn go" disabled={busy}>{password ? "Sign in" : "Mail me a link"}</button>
            {me?.oidc && <a className="btn" href="/api/auth/oidc/start">Sign in with campus account</a>}
            <p className="hint">Registering for an event? You do not need an account.</p>
          </form>
        )}
      </div>
    </Campus>
  );
}
