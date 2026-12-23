import { Link } from "wouter";
import type { ReactNode } from "react";

export function Top({ me, children }: { me?: any; children?: ReactNode }) {
  return (
    <header className="top">
      <Link href="/app" className="wordmark">Formsette</Link>
      {children}
      <span className="who">{me?.user?.email}</span>
    </header>
  );
}
