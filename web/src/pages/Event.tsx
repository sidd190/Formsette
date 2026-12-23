import { lazy, Suspense, useEffect } from "react";
import { Link } from "wouter";
import { useLoad, when } from "../lib/api";
import { Gate, Loading, Title } from "../ui";
import { Top } from "./Top";

const Builder = lazy(() => import("./Builder"));
const Responses = lazy(() => import("./Responses"));
const Messages = lazy(() => import("./Messages"));
const Attendance = lazy(() => import("./Attendance"));
const Door = lazy(() => import("./Door"));
const Settings = lazy(() => import("./Settings"));

export type EventData = {
  id: string; slug: string; title: string; description: string; venue: string; startsAt: number; endsAt: number; deadline: number; capacity: number;
  status: string; formVersion: number; settings: any; draft: import("../lib/form").Form;
};
export type TabProps = { base: string; org: string; event: EventData; role: string; reload: () => void };

const TABS = [
  ["form", "Form", "edit", Builder], ["responses", "Responses", "read", Responses], ["messages", "Messages", "edit", Messages],
  ["door", "Door", "any", Door], ["attendance", "Attendance", "edit", Attendance], ["settings", "Settings", "edit", Settings],
] as const;

export default function EventPage({ org, id, tab }: { org: string; id: string; tab: string }) {
  const me = useLoad("/me");
  const base = `/orgs/${org}/events/${id}`;
  const orgData = useLoad(`/orgs/${org}`);
  const ev = useLoad<EventData>(base);
  const role: string = orgData.data?.role || "";
  const can = (need: string) => need === "any" || ["owner", "admin", "organizer"].includes(role) || (need === "read" && role === "reviewer");
  const tabs = TABS.filter((t) => can(t[2]));
  const current = tabs.find((t) => t[0] === tab) || tabs[0];
  const Body = current?.[3];
  const ready = !!ev.data && !!orgData.data;
  useEffect(() => {
    const bar = document.querySelector<HTMLElement>(".tabs"), here = bar?.querySelector<HTMLElement>("[aria-current]");
    if (bar && here) bar.scrollLeft = here.offsetLeft - bar.offsetLeft - 24;
  }, [ready, tab]);
  return (
    <>
      <Top me={me.data}>
        <nav aria-label="Breadcrumb" className="crumbs"><Link href={`/app/o/${org}`}>{orgData.data?.name}</Link></nav>
      </Top>
      <main className="page">
        <Gate error={ev.error || orgData.error} loading={!ev.data || !orgData.data}>
          {ev.data && (
            <>
              <div className="head">
                <div>
                  <Title>{ev.data.title}</Title>
      <h1>{ev.data.title}</h1>
                  <p className="lede">{[when(ev.data.startsAt), ev.data.venue].filter(Boolean).join(", ")} <span className={"tag " + ev.data.status}>{ev.data.status}</span></p>
                </div>
                <div className="actions">
                  {ev.data.status !== "draft" && <a className="btn" href={`/e/${ev.data.slug}`}>Public page</a>}
                  {role !== "reviewer" && <Link href={`/scan/${org}/${id}`} className="btn go">Open scanner</Link>}
                </div>
              </div>
              <nav className="tabs" aria-label="Event">
                {tabs.map((t) => <Link key={t[0]} href={`/app/o/${org}/e/${id}/${t[0]}`} aria-current={t === current ? "page" : undefined}>{t[1]}</Link>)}
              </nav>
              <Suspense fallback={<Loading />}>
                {Body && <div className="tab-body" key={current[0]}><Body base={base} org={org} event={ev.data} role={role} reload={ev.reload} /></div>}
              </Suspense>
            </>
          )}
        </Gate>
      </main>
    </>
  );
}
