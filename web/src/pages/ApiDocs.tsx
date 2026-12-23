import { Title } from "../ui";
import { useLoad } from "../lib/api";
import { Link } from "wouter";

export default function ApiDocs() {
  const { data } = useLoad("/openapi.json");
  return (
    <>
    <header className="top"><Link href="/" className="wordmark">Formsette</Link><Link href="/login" className="who">Organizer sign in</Link></header>
    <main className="page">
      <Title>REST API</Title>
      <h1>REST API</h1>
      <p>Create a token under your organization, then send <code>Authorization: Bearer fst_...</code>. A token acts as you, inside that organization only. Bodies are JSON. The machine-readable form is <a href="/api/openapi.json">/api/openapi.json</a>.</p>
      <p>Webhooks carry <code>X-Formsette-Signature: sha256=HEX</code>, an HMAC-SHA256 of the body under the secret shown when you add them. Events: <code>registration.created</code>, <code>registration.state</code>, <code>attendance.checked_in</code>.</p>
      <dl className="api">
        {data && Object.entries(data.paths).flatMap(([path, ops]: [string, any]) => Object.entries(ops).map(([m, op]: [string, any]) => (
          <div key={m + path}><dt><code><b className={"verb " + m}>{m.toUpperCase()}</b> {path}</code></dt><dd>{op.summary}<small>{op.description}</small></dd></div>
        )))}
      </dl>
    </main>
    </>
  );
}
