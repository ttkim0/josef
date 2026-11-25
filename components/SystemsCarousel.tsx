"use client";

import { useState } from "react";
import DotBrain from "./DotBrain";
import { useLayout } from "./AmbientBrain";

export default function SystemsCarousel() {
  const layout = useLayout();
  const [i, setI] = useState(5);
  const systems = layout?.systems ?? [];
  const n = systems.length || 14;
  const s = systems[i];
  const go = (d: number) => setI((x) => (x + d + n) % n);
  const medial = s && ["scene", "valuation", "memory", "social", "cingulate"].includes(s.id);
  const view = medial ? "left_medial" : "left_lateral";
  return (
    <>
      <div className="sys-stage">
        <button className="sys-side" onClick={() => go(-1)} aria-label="Previous system">
          <DotBrain layout={layout} views={[view]} theme="light" ambient highlight={(i - 1 + n) % n} />
        </button>
        <div className="sys-circle">
          <DotBrain layout={layout} views={[view]} theme="light" ambient highlight={i} />
        </div>
        <button className="sys-side" onClick={() => go(1)} aria-label="Next system">
          <DotBrain layout={layout} views={[view]} theme="light" ambient highlight={(i + 1) % n} />
        </button>
      </div>
      <div className="sys-info">
        <span className="pill caps">Cortical systems ({String(n).padStart(2, "0")})</span>
        <h3>{s?.name ?? "Language"}</h3>
        <p className="caps" style={{ margin: 0 }}>{s?.function ?? ""}</p>
        <span className="caps ghost">{s ? `${s.short} · ${s.ref}` : ""}</span>
      </div>
      <div className="sys-ctrl">
        <div className="progress">
          <span className="num">({String(i + 1).padStart(2, "0")}/{String(n).padStart(2, "0")})</span>
          <span className="bar"><i style={{ width: `${((i + 1) / n) * 100}%` }} /></span>
        </div>
        <div style={{ display: "flex", gap: 10 }}>
          <button className="round" onClick={() => go(-1)} aria-label="Previous">←</button>
          <button className="round dark" onClick={() => go(1)} aria-label="Next">→</button>
        </div>
      </div>
    </>
  );
}
