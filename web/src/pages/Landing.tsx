import { Link } from "wouter";
import { Flow } from "../Flow";
import { Scene, Street } from "../Scenes";
import { STAGES } from "../lib/journey";
import { StageScreen } from "../StageScreen";

export default function Landing() {
  return (
    <div className="landing">
      <div className="opening">
        <header className="land-top">
          <span className="wordmark">Formsette</span>
          <nav>
            <a href="#steps">How it goes</a>
            <a href="#run">Run it</a>
            <Link href="/login" className="btn go">Organizer sign in</Link>
          </nav>
        </header>
        <div className="pitch">
          <h1>From the form to the signed sheet</h1>
          <p>Formsette runs one campus event end to end. Sign-ups, shortlist, messages, QR entry at the door, attendance for club hours.</p>
          <div className="actions">
            <a href="#run" className="btn go">Run it for your club</a>
            <a href="#steps" className="btn tick">See how it goes</a>
          </div>
        </div>
        <Flow />
        <Street />
      </div>
      <main>
        <section id="steps" className="steps">
          <h2>One event, notice board to signed sheet</h2>
          <ol>
            {STAGES.map(([when, title, text], i) => (
              <li key={title}>
                <Scene stage={i} />
                <p className="when">{when}</p>
                <h3>{title}</h3>
                <p>{text}</p>
              </li>
            ))}
          </ol>
        </section>
        <section className="screens">
          <h2>What is on the screen</h2>
          <div>
            {[[0, "The form, on their phone"], [1, "The pile, on your laptop"], [5, "The answer at the door"], [7, "The sheet, ready to print"]].map(([stage, name]) => (
              <figure key={stage}><StageScreen stage={stage as number} /><figcaption>{name}</figcaption></figure>
            ))}
          </div>
        </section>
        <section className="truth">
          <h2>What it will not do for you</h2>
          <div>
            <p>A code proves a ticket was shown, not who held it. A friend can video-call their screen. A volunteer can mark someone by hand. Scanners trust their own clock. The college ID check is still yours.</p>
            <p>It is not a college ERP, a payment system or a general form builder.</p>
          </div>
        </section>
        <section id="run" className="run">
          <div>
            <h2>Run it for your club</h2>
            <p>A single program and a SQLite database. No Redis, no queue, no cloud account. Free software under the AGPL.</p>
            <p>Put HTTPS in front: phones only give a web page the camera over a secure address. <Link href="/api-docs">REST API</Link> and webhooks are included.</p>
            <div className="actions"><Link href="/login" className="btn go">Organizer sign in</Link></div>
          </div>
          <div>
            <pre tabIndex={0}><code>{`docker build -t formsette .
docker run -p 3300:3300 -v formsette:/data \\
  -e FORMSETTE_BASE_URL=https://events.example.edu formsette
docker exec CONTAINER formsette admin you@example.edu`}</code></pre>
            <p>The last command prints your sign-in link. Then:</p>
            <ol>
              <li>Create your organization and add your team by email.</li>
              <li>Build the form, set seats and a deadline, publish.</li>
              <li>Print the QR poster. Sign-ups start arriving.</li>
              <li>On the night, open the scanner on two phones before the doors do.</li>
            </ol>
          </div>
        </section>
      </main>
      <div className="homeward"><Street home /></div>
      <footer className="land-foot">
        <span className="wordmark">Formsette</span>
        <nav aria-label="Footer"><a href="#steps">How it goes</a><a href="#run">Run it</a><Link href="/api-docs">REST API</Link><Link href="/login">Organizer sign in</Link></nav>
        <p>Free software, AGPL-3.0.</p>
      </footer>
    </div>
  );
}
