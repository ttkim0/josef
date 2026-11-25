"use client";

import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import ConsoleTop from "@/components/ConsoleTop";
import DotBrain from "@/components/DotBrain";
import { useLayout } from "@/components/AmbientBrain";
import { fmtTime, savedScans, signed } from "@/lib/api";
import { EXAMPLES } from "@/lib/config";
import { useScan, type ScanState } from "@/lib/useScan";
import type { SavedScan } from "@/lib/types";

const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));

function meanFrame(s: ScanState): Float32Array | null {
  if (!s.result || !s.frames) return null;
  const T = s.result.frames.n, C = s.result.frames.cells;
  const m = new Float32Array(C);
  for (let t = 0; t < T; t++) for (let c = 0; c < C; c++) m[c] += s.frames[t * C + c];
  // back to model units so two scans with different colour scales are comparable
  for (let c = 0; c < C; c++) m[c] = ((m[c] / T - 128) / 127) * s.result.frames.vmax;
  return m;
}

function Picker({ which, value, options, onPick }: { which: string; value: string | null; options: SavedScan[]; onPick: (id: string) => void }) {
  return (
    <select className="field" aria-label={`Scan ${which}`} value={value ?? ""} onChange={(e) => onPick(e.target.value)}>
      <option value="" disabled>Choose scan {which}…</option>
      {options.map((o) => (<option key={o.id} value={o.id}>{o.title} ({o.kind})</option>))}
    </select>
  );
}

function Row({ name, sub, a, b, unit, lo, hi }: { name: string; sub?: string; a: number; b: number; unit: string; lo: number; hi: number }) {
  const d = b - a;
  const pos = (v: number) => `${clamp((v - lo) / (hi - lo), 0, 1) * 100}%`;
  const dp = unit === "" ? 0 : 2;
  return (
    <div className="delta-row">
      <span>{name}{sub && <small className="tiny" style={{ display: "block" }}>{sub}</small>}</span>
      <span className="v">{unit === "" ? a : signed(a)}</span>
      <span className="duo"><i className="a" style={{ left: pos(a) }} /><i className="b" style={{ left: pos(b) }} /></span>
      <span className="v">{unit === "" ? b : signed(b)}</span>
      <span className={`d ${d > 0 ? "up" : d < 0 ? "down" : ""}`}>{signed(d, dp)}{unit}</span>
    </div>
  );
}

function Compare() {
  const router = useRouter();
  const params = useSearchParams();
  const a = params.get("a"), b = params.get("b");
  const layout = useLayout();
  const A = useScan(a), B = useScan(b);
  const [options, setOptions] = useState<SavedScan[]>([]);
  useEffect(() => setOptions([...savedScans(), ...EXAMPLES.map((e) => ({ id: e.id, title: `${e.title} · example`, kind: e.kind, created: 0 }))]), []);
  // scans opened by link may not be in this browser's list
  const withLinked = useMemo(() => {
    const out = [...options];
    for (const [id, s] of [[a, A], [b, B]] as const)
      if (id && !out.some((o) => o.id === id)) out.push({ id, title: s.title || `Scan ${id.slice(0, 6)}`, kind: s.result?.kind ?? "video", created: 0 });
    return out;
  }, [options, a, b, A, B]);
  const pick = (k: "a" | "b", id: string) => { const p = new URLSearchParams(params.toString()); p.set(k, id); router.replace(`/compare?${p}`); };

  const mA = useMemo(() => meanFrame(A), [A]), mB = useMemo(() => meanFrame(B), [B]);
  const refA = useRef<Float32Array | null>(null), refB = useRef<Float32Array | null>(null), refD = useRef<Float32Array | null>(null);
  useEffect(() => {
    if (!mA || !mB || mA.length !== mB.length) return;
    const n = mA.length;
    let vmax = 1e-6, dmax = 1e-6;
    for (let i = 0; i < n; i++) { vmax = Math.max(vmax, Math.abs(mA[i]), Math.abs(mB[i])); dmax = Math.max(dmax, Math.abs(mB[i] - mA[i])); }
    const fa = new Float32Array(n), fb = new Float32Array(n), fd = new Float32Array(n);
    for (let i = 0; i < n; i++) { fa[i] = mA[i] / vmax; fb[i] = mB[i] / vmax; fd[i] = (mB[i] - mA[i]) / dmax; }
    refA.current = fa; refB.current = fb; refD.current = fd;
  }, [mA, mB]);

  const ra = A.result, rb = B.result;
  const both = ra && rb && layout;
  const scored = !!(ra?.norms && rb?.norms);
  const curve = (s: number[], span: number, color: string, dash?: string) => {
    const lo = -2, hi = 2;
    const d = s.map((v, k) => `${k ? "L" : "M"}${((k + 0.5) / span * 1000).toFixed(1)} ${(100 - ((clamp(v, lo, hi) - lo) / (hi - lo)) * 100).toFixed(1)}`).join(" ");
    return <path d={d} fill="none" stroke={color} strokeWidth="1.6" strokeDasharray={dash} vectorEffect="non-scaling-stroke" />;
  };

  return (
    <div className="c-body">
      <div className="c-wrap">
        <ConsoleTop crumb={<>Console – <b>Compare</b></>} active="/compare" />
        <div style={{ marginTop: 26 }}>
          <h1 className="c-title">A / B cortical comparison</h1>
          <p className="c-sub">Same model, two stimuli. Every difference below is B minus A.</p>
        </div>
        <div className="cmp">
          <Picker which="A" value={a} options={withLinked} onPick={(id) => pick("a", id)} />
          <Picker which="B" value={b} options={withLinked} onPick={(id) => pick("b", id)} />
        </div>
        {options.length === 0 && !a && !b && <p className="note">No scans in this browser yet. <a href="/analyze?mode=ab">Run an A / B scan</a> to compare two versions.</p>}

        {(a || b) && !both && (
          <div className="cmp">
            {[A, B].map((s, k) => (
              <section className="g" key={k} style={{ minHeight: 120 }}>
                <h4>Scan {k ? "B" : "A"} <span className="more">{s.result ? "ready" : s.job ? (s.job.status === "queued" ? `in line${s.job.position ? ` · ${s.job.position} ahead` : ""}` : s.job.stage) : (k ? b : a) ? "loading" : "not chosen"}</span></h4>
                <p className="c-sub">{s.title || "—"}</p>
                {s.error && <p className="err">{s.error}</p>}
                {!s.result && s.job && s.job.status !== "failed" && <div className="spinner" style={{ width: 28, height: 28 }} />}
              </section>
            ))}
          </div>
        )}

        {both && (
          <>
            <div className="cmp">
              {[{ s: A, r: ra, ref: refA, id: a!, k: "A" }, { s: B, r: rb, ref: refB, id: b!, k: "B" }].map(({ s, r, ref, id, k }) => (
                <section className="g glow" key={k}>
                  <h4><span className="badge peak" style={k === "A" ? { background: "#f1f1f0", color: "var(--cream)" } : undefined}>{k}</span> {s.title} <a className="more" href={`/scan/${id}`}>open scan →</a></h4>
                  <div style={{ display: "flex", alignItems: "flex-end", gap: 22, marginTop: 14, flexWrap: "wrap" }}>
                    <div className="big">{r.summary.engagement ?? signed(r.summary.engagement_z)}<small>{r.summary.engagement !== null ? "/ 100 engagement" : "σ engagement"}</small></div>
                    <span className="tiny">{r.kind} · {fmtTime(r.duration)}</span>
                  </div>
                  <DotBrain layout={layout} views={["left_lateral", "right_lateral"]} theme="light" valuesRef={ref} />
                </section>
              ))}
            </div>
            <div className="two">
              <section className="g">
                <h4>Indices <span className="more">{scored ? "score / 100 · Δ in points" : "σ within each clip"}</span></h4>
                <div style={{ marginTop: 8 }}>
                  {scored && <Row name="Engagement" a={ra.summary.engagement!} b={rb.summary.engagement!} unit="" lo={0} hi={100} />}
                  {scored && <Row name="Hook" sub={`first ${ra.summary.hook_seconds}s`} a={ra.summary.hook!} b={rb.summary.hook!} unit="" lo={0} hi={100} />}
                  {scored && <Row name="Hold" sub="% of runtime above reference" a={ra.summary.hold!} b={rb.summary.hold!} unit="" lo={0} hi={100} />}
                  {ra.indices.map((ix, k) => scored
                    ? <Row key={ix.id} name={ix.name} a={ix.score!} b={rb.indices[k].score!} unit="" lo={0} hi={100} />
                    : <Row key={ix.id} name={ix.name} a={ix.z} b={rb.indices[k].z} unit=" σ" lo={-2} hi={2} />)}
                </div>
                <h4 style={{ marginTop: 26 }}>Cortical systems <span className="more">mean σ · Δ = B − A</span></h4>
                <div style={{ marginTop: 8 }}>
                  {ra.systems.map((s, k) => (<Row key={s.id} name={s.name} sub={s.short} a={s.z} b={rb.systems[k].z} unit=" σ" lo={-2} hi={2} />))}
                </div>
              </section>
              <div className="c-col">
                <section className="g">
                  <h4>Where they differ <span className="more">B − A · clip means</span></h4>
                  <DotBrain layout={layout} views={["left_lateral", "right_lateral", "left_medial", "right_medial"]} columns={2} theme="light" valuesRef={refD} />
                  <p className="tiny">Bright: B drives this cortex more than A. Dark: less.</p>
                </section>
                <section className="g">
                  <h4>Engagement over time <span className="more">σ, clipped at ±2</span></h4>
                  <svg viewBox="0 0 1000 100" preserveAspectRatio="none" style={{ width: "100%", height: 130, marginTop: 10 }} role="img" aria-label="Engagement curves for A and B">
                    <line x1="0" x2="1000" y1="50" y2="50" stroke="rgba(16,16,16,.22)" strokeDasharray="2 6" vectorEffect="non-scaling-stroke" />
                    {curve(ra.engagement_smooth, Math.max(ra.n_seconds, rb.n_seconds), "#101010")}
                    {curve(rb.engagement_smooth, Math.max(ra.n_seconds, rb.n_seconds), "#8460dc")}
                  </svg>
                  <p className="tiny"><span style={{ color: "#101010" }}>━ A</span> &nbsp; <span style={{ color: "#8460dc" }}>━ B</span> &nbsp; · same time axis, seconds from start</p>
                </section>
              </div>
            </div>
            <p className="note">Josef does not estimate uncertainty yet, so treat small gaps as ties. Differences are predictions for an average brain and have not been validated against click-through or retention. <a href="/method">Method and limits</a>.</p>
          </>
        )}
      </div>
    </div>
  );
}

export default function Page() {
  return <Suspense><Compare /></Suspense>;
}
