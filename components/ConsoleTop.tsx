"use client";

import { useEffect, useState } from "react";
import { getHealth } from "@/lib/api";
import type { Health } from "@/lib/types";

export function useHealth(pollMs = 20000) {
  const [health, setHealth] = useState<Health | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    const tick = () => getHealth().then((h) => live && setHealth(h)).catch(() => live && setHealth(null));
    tick();
    const id = setInterval(tick, pollMs);
    return () => { live = false; clearInterval(id); };
  }, [pollMs]);
  return health;
}

export function WorkerChip({ health }: { health: Health | null | undefined }) {
  if (health === undefined) return <span className="chip">Checking GPU…</span>;
  if (health === null) return <span className="chip off" title="The GPU worker is not reachable. Saved examples still open.">GPU worker offline</span>;
  if (health.model_error) return <span className="chip off" title={health.model_error.slice(-300)}>Model failed to load</span>;
  if (!health.model_loaded) return <span className="chip off">Model loading…</span>;
  return <span className="chip live">{health.gpu?.name?.replace("NVIDIA ", "") ?? "GPU"} · <b>{health.running ? `busy, ${health.queue} waiting` : "ready"}</b></span>;
}

export default function ConsoleTop({ crumb, active, children }: { crumb: React.ReactNode; active?: string; children?: React.ReactNode }) {
  const links = [["/analyze", "New scan"], ["/compare", "Compare"], ["/method", "Method"]];
  return (
    <header className="c-top">
      <a className="c-logo" href="/" aria-label="Josef home"><i /></a>
      <span className="chip">{crumb}</span>
      {children}
      <nav className="c-nav" aria-label="Console">
        {links.map(([href, label]) => (
          <a key={href} href={href} className={`chip btnlike ${active === href ? "solid" : ""}`}>{label}</a>
        ))}
      </nav>
    </header>
  );
}
