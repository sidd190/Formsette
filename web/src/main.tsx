import "@fontsource/tiro-devanagari-hindi/400.css";
import "@fontsource/martian-mono/400.css";
import "@fontsource/mukta/400.css";
import "@fontsource/mukta/600.css";
import "@fontsource/mukta/700.css";
import "./theme.css";
import { lazy, StrictMode, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { Route, Switch, Link } from "wouter";
import { Toaster, Empty, Loading } from "./ui";
import { Campus } from "./Scenes";

const Landing = lazy(() => import("./pages/Landing"));
const Login = lazy(() => import("./pages/Login"));
const Staff = lazy(() => import("./pages/Staff"));
const EventPage = lazy(() => import("./pages/Event"));
const Public = lazy(() => import("./pages/Public"));
const Club = lazy(() => import("./pages/Club"));
const Mine = lazy(() => import("./pages/Mine"));
const Scan = lazy(() => import("./pages/Scan"));
const Poster = lazy(() => import("./pages/Print").then((m) => ({ default: m.Poster })));
const Sheet = lazy(() => import("./pages/Print").then((m) => ({ default: m.Sheet })));
const ApiDocs = lazy(() => import("./pages/ApiDocs"));

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Toaster>
      <Suspense fallback={<Loading />}>
        <Switch>
          <Route path="/" component={Landing} />
          <Route path="/login" component={Login} />
          <Route path="/app">{() => <Staff />}</Route>
          <Route path="/app/o/:org">{(p) => <Staff org={p.org} />}</Route>
          <Route path="/app/o/:org/e/:event/:tab?">{(p) => <EventPage org={p.org} id={p.event} tab={p.tab || "form"} />}</Route>
          <Route path="/scan/:org/:event">{(p) => <Scan org={p.org} id={p.event} />}</Route>
          <Route path="/print/poster/:org/:event">{(p) => <Poster org={p.org} id={p.event} />}</Route>
          <Route path="/print/sheet/:org/:event">{(p) => <Sheet org={p.org} id={p.event} />}</Route>
          <Route path="/e/:slug">{(p) => <Public slug={p.slug} />}</Route>
          <Route path="/c/:slug">{(p) => <Club slug={p.slug} />}</Route>
          <Route path="/r" component={Mine} />
          <Route path="/api-docs" component={ApiDocs} />
          <Route><Campus><Link href="/" className="wordmark">Formsette</Link><Empty>There is no page here. <Link href="/">Start over</Link>.</Empty></Campus></Route>
        </Switch>
      </Suspense>
    </Toaster>
  </StrictMode>,
);
if (import.meta.env.PROD && "serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js");
// Sign-in and registration links differ only in the fragment, which does not reload the page by itself.
addEventListener("hashchange", () => {
  if (location.hash.length > 1 && (location.pathname === "/login" || location.pathname === "/r")) location.reload();
});
