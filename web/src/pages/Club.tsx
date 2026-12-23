// Where students find what a club has open.
import { Link } from "wouter";
import { useLoad, when } from "../lib/api";
import { Empty, Loading, Title } from "../ui";
import { Campus } from "../Scenes";

export default function Club({ slug }: { slug: string }) {
  const { data, error } = useLoad(`/public/clubs/${slug}`);
  if (error) return <Campus><Empty>{error.status === 404 ? "There is no club here." : error.message}</Empty></Campus>;
  if (!data) return <Loading />;
  return (
    <main className="page">
      <Title>{data.name}</Title>
      <h1>{data.name}</h1>
      {data.events.length === 0 && <Empty>Nothing coming up right now.</Empty>}
      <ul className="rows">
        {data.events.map((e: any) => (
          <li key={e.slug}><Link href={`/e/${e.slug}`} className="row"><b>{e.title}</b><span>{[when(e.startsAt), e.venue].filter(Boolean).join(", ")}</span></Link></li>
        ))}
      </ul>
    </main>
  );
}
