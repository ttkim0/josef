"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import DotBrain, { systemAnchor } from "./DotBrain";
import { fmtTime, scanBase, signed, thumbUrl } from "@/lib/api";
import type { BrainLayout, ScanResult } from "@/lib/types";

export const SYS_COLORS = ["#2b2b2b", "#5b3fb5", "#8460dc", "#b09ae8", "#4f86d9", "#3aa6a0", "#58b36a", "#d6548f", "#e77fb0", "#f09a5c", "#e0b63a", "#9a6b4f", "#7c8aa0", "#b9b9b9"];
const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));

function Gauge({ score, z }: { score: number | null; z: number }) {
  const f = score !== null ? score / 100 : clamp((z + 2) / 4, 0, 1);
  const a = Math.PI * (1 - f);
  const cx = 150, cy = 150, r = 120;
  const pt = (ang: number, rad = r) => [cx + rad * Math.cos(ang), cy - rad * Math.sin(ang)];
  const [x, y] = pt(a);
  const arc = (from: number, to: number) => { const [x0, y0] = pt(from); const [x1, y1] = pt(to); return `M${x0} ${y0} A${r} ${r} 0 0 1 ${x1} ${y1}`; };
  return (
    <div className="gauge">
      <svg viewBox="0 0 300 170" role="img" aria-label={`Engagement ${score ?? signed(z)}`}>
        <path d={arc(Math.PI, 0)} fill="none" stroke="rgba(16,16,16,.25)" strokeWidth="1.5" strokeDasharray="1 7" strokeLinecap="round" />
        <path d={arc(Math.PI, a)} fill="none" stroke="#101010" strokeWidth="2" strokeLinecap="round" />
        <circle cx={x} cy={y} r="7" fill="#101010" /><circle cx={x} cy={y} r="13" fill="none" stroke="rgba(16,16,16,.2)" />
      </svg>
      <div className="mid"><span className="big">{score ?? signed(z)}<small>{score !== null ? "/ 100" : "σ"}</small></span></div>
      <div className="ends"><span>Below</span><span>Reference</span><span>Above</span></div>
    </div>
  );
}

export default function ScanViewer({ id, result, frames, layout, title, created }: { id: string; result: ScanResult; frames: Uint8Array; layout: BrainLayout; title: string; created?: number }) {
  const T = result.frames.n, C = result.frames.cells;
  const times = result.times;
  const mediaRef = useRef<HTMLVideoElement & HTMLAudioElement>(null);
  const valuesRef = useRef<Float32Array | null>(new Float32Array(C));
  const clock = useRef({ t: 0, playing: false, last: 0, rate: 1 });
  const [now, setNow] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [rate, setRate] = useState(1);
  const [relative, setRelative] = useState(true);
  const [selected, setSelected] = useState<number | null>(null);
  const [hovered, setHovered] = useState<number | null>(null);
  const isImage = result.kind === "image";
  const span = Math.max(1, (times[T - 1] ?? T - 1) + 1);

  // mean frame, for "change vs clip average"
  const meanFrame = useMemo(() => {
    const m = new Float32Array(C);
    for (let t = 0; t < T; t++) for (let c = 0; c < C; c++) m[c] += frames[t * C + c];
    for (let c = 0; c < C; c++) m[c] = m[c] / T;
    return m;
  }, [frames, T, C]);
  const relGain = useMemo(() => {
    // scale so the 99th percentile of |frame - mean| fills the colour range
    const sample: number[] = [];
    const step = Math.max(1, Math.floor((T * C) / 20000));
    for (let k = 0; k < T * C; k += step) sample.push(Math.abs(frames[k] - meanFrame[k % C]));
    sample.sort((a, b) => a - b);
    return 1 / Math.max(4, sample[Math.floor(sample.length * 0.99)] || 1);
  }, [frames, meanFrame, T, C]);

  const indexAt = useCallback((t: number) => {
    let lo = 0, hi = T - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (times[mid] <= t) lo = mid; else hi = mid - 1; }
    return lo;
  }, [times, T]);

  // animation loop: read the media clock, blend the two nearest brain frames
  useEffect(() => {
    let raf = 0, lastUi = 0;
    const loop = (ts: number) => {
      raf = requestAnimationFrame(loop);
      const c = clock.current;
      const el = mediaRef.current;
      if (el && !isImage) { c.t = el.currentTime; }
      else if (c.playing) { c.t = (c.t + ((ts - (c.last || ts)) / 1000) * c.rate) % span; }
      c.last = ts;
      const i = indexAt(c.t), j = Math.min(T - 1, i + 1);
      const frac = j === i ? 0 : clamp((c.t - times[i]) / Math.max(0.001, times[j] - times[i]), 0, 1);
      const out = valuesRef.current!;
      const a = i * C, b = j * C;
      if (relative) for (let k = 0; k < C; k++) out[k] = clamp((frames[a + k] * (1 - frac) + frames[b + k] * frac - meanFrame[k]) * relGain, -1, 1);
      else for (let k = 0; k < C; k++) out[k] = (frames[a + k] * (1 - frac) + frames[b + k] * frac - 128) / 127;
      if (ts - lastUi > 120) { lastUi = ts; setNow(c.t); }
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [frames, meanFrame, relGain, relative, indexAt, isImage, span, times, T, C]);

  const seek = useCallback((t: number) => {
    const v = clamp(t, 0, span - 0.05);
    clock.current.t = v;
    if (mediaRef.current && !isImage) mediaRef.current.currentTime = v;
    setNow(v);
  }, [span, isImage]);
  const toggle = () => {
    if (isImage) { clock.current.playing = !clock.current.playing; setPlaying(clock.current.playing); return; }
    const el = mediaRef.current; if (!el) return;
    if (el.paused) el.play().catch(() => {}); else el.pause();
  };
  const setSpeed = (r: number) => { setRate(r); clock.current.rate = r; if (mediaRef.current) mediaRef.current.playbackRate = r; };

  const i = indexAt(now);
  const dominantIdx = result.systems.findIndex((s) => s.id === result.dominant_system[i]);
  const active = selected ?? hovered ?? dominantIdx;
  const sys = result.systems[active] ?? result.systems[0];
  const basis = result.summary.basis === "reference" ? "vs reference set" : "within this clip";
  const anchorView = ["scene", "valuation", "memory", "cingulate", "social"].includes(sys.id) ? "left_medial" : "left_lateral";
  const anchor = useMemo(() => systemAnchor(layout, anchorView, active), [layout, anchorView, active]);
  const said = useMemo(() => result.words.filter((w) => w.start >= now - 2.2 && w.start <= now + 1.2), [result.words, now]);

  // timeline geometry
  const eng = result.engagement_smooth;
  const lo = Math.min(...eng, -0.5), hi = Math.max(...eng, 0.5);
  const X = (t: number) => (t / span) * 1000;
  const Y = (v: number) => 70 - ((v - lo) / (hi - lo || 1)) * 60;
  const path = eng.map((v, k) => `${k ? "L" : "M"}${X(times[k] + 0.5).toFixed(1)} ${Y(v).toFixed(1)}`).join(" ");
  const zs = sys.z_series;
  const zlo = Math.min(...zs), zhi = Math.max(...zs);
  const sysPath = zs.map((v, k) => `${k ? "L" : "M"}${X(times[k] + 0.5).toFixed(1)} ${(70 - ((v - zlo) / (zhi - zlo || 1)) * 60).toFixed(1)}`).join(" ");
  const tlRef = useRef<HTMLDivElement>(null);
  const drag = (e: React.PointerEvent) => {
    const r = tlRef.current!.getBoundingClientRect();
    seek(((e.clientX - r.left) / r.width) * span);
  };
  const S = result.summary;
  const media = `${scanBase(id)}/${result.media}`;

  return (
    <>
      <div className="c-grid">
        {/* left */}
        <div className="c-col">
          <div style={{ padding: "6px 4px 2px" }}>
            <h1 className="c-title">Cortical response telemetry</h1>
            <p className="c-sub">{title}{created ? ` · ${new Date(created * 1000).toLocaleString(undefined, { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })}` : ""}</p>
          </div>
          <section className="g">
            <div className="player">
              {result.kind === "video" && <video ref={mediaRef} src={media} poster={`${scanBase(id)}/poster.jpg`} controls playsInline preload="metadata" onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} />}
              {result.kind === "image" && <img src={`${scanBase(id)}/poster.jpg`} alt="Uploaded image" />}
              {result.kind === "audio" && <audio ref={mediaRef} src={media} controls style={{ width: "92%" }} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} />}
            </div>
            <p className="said" aria-live="off">{said.length ? said.map((w, k) => (w.start <= now && now <= w.end + 0.3 ? <b key={k}>{w.text} </b> : <span key={k}>{w.text} </span>)) : result.words.length ? "…" : isImage ? "Still image, shown to the model for ten seconds." : "No speech detected in this clip."}</p>
          </section>
          <section className="g glow">
            <h4>Engagement index <span className="more">{basis}</span></h4>
            <Gauge score={S.engagement} z={S.engagement_z} />
            <div className="trio">
              <div><span className="tiny">Hook · first {S.hook_seconds}s</span><b>{S.hook ?? signed(S.hook_z)}{S.hook !== null ? "" : " σ"}</b></div>
              <div><span className="tiny">Hold</span><b>{S.hold !== null ? `${S.hold}%` : "n/a"}</b></div>
              <div><span className="tiny">Momentum</span><b>{signed(S.momentum)} σ</b></div>
              <div><span className="tiny">Onset affect</span><b>{S.onset_affect_z != null ? `${signed(S.onset_affect_z)} σ` : "n/a"}</b></div>
            </div>
            <p className="explain">Weighted sum of five indices. <b>Hook</b>: the first {S.hook_seconds} seconds. <b>Hold</b>: share of runtime above the reference average. <b>Momentum</b>: last third minus first. <b>Onset affect</b>: medial prefrontal minus anterior insula in the first {S.onset_seconds ?? 4} seconds, the cortical part of the pattern that forecast YouTube watch time in Tong et al., 2020.</p>
          </section>
        </div>

        {/* middle */}
        <div className="c-col mid">
          <section className="stage">
            <div className="stage-views">
              {["left_lateral", "right_lateral", "left_medial", "right_medial"].map((v) => (
                <figure key={v}>
                  <figcaption className="tiny">{v.replace("_", " · ")}</figcaption>
                  <DotBrain layout={layout} views={[v]} theme="light" valuesRef={valuesRef} highlight={selected ?? hovered} onHover={setHovered} />
                  {v === anchorView && anchor && (
                    <div className="cross">
                      <i className="h" style={{ top: `${anchor.y * 100}%` }} /><i className="v" style={{ left: `${anchor.x * 100}%` }} />
                      <span className="ring" style={{ left: `${anchor.x * 100}%`, top: `${anchor.y * 100}%` }} />
                      <span className={`tag ${anchor.x > 0.55 ? "flip" : ""}`} style={{ left: `${anchor.x * 100}%`, top: `${anchor.y * 100}%` }}>{sys.name}<small>{signed(sys.z_series[i])} σ at {fmtTime(now)}</small></span>
                    </div>
                  )}
                </figure>
              ))}
            </div>
          </section>
          <section className="g" style={{ padding: "14px 18px 16px" }}>
            <div className="transport">
              <button className="play" onClick={toggle} aria-label={playing ? "Pause" : "Play"}>{playing ? "❚❚" : "▶"}</button>
              <div className="tl" ref={tlRef} onPointerDown={(e) => { (e.target as Element).setPointerCapture?.(e.pointerId); drag(e); }} onPointerMove={(e) => e.buttons === 1 && drag(e)}
                role="slider" aria-label="Timeline" aria-valuemin={0} aria-valuemax={Math.round(span)} aria-valuenow={Math.round(now)} tabIndex={0}
                onKeyDown={(e) => { if (e.key === "ArrowRight") seek(now + 1); if (e.key === "ArrowLeft") seek(now - 1); }}>
                <svg viewBox="0 0 1000 86" preserveAspectRatio="none">
                  <line x1="0" x2="1000" y1={Y(0)} y2={Y(0)} stroke="rgba(16,16,16,.22)" strokeDasharray="2 6" vectorEffect="non-scaling-stroke" />
                  <path d={`${path} L1000 86 L0 86 Z`} fill="rgba(132,96,220,.12)" />
                  <path d={path} fill="none" stroke="#8460dc" strokeWidth="1.6" vectorEffect="non-scaling-stroke" />
                  <path d={sysPath} fill="none" stroke="rgba(16,16,16,.45)" strokeWidth="1" strokeDasharray="3 3" vectorEffect="non-scaling-stroke" />
                  {result.moments.map((m, k) => (<circle key={k} cx={X(m.t + 0.5)} cy={Y(m.engagement_z)} r="4" fill={m.type === "peak" ? "#101010" : "#e08a4a"} />))}
                </svg>
                <span className="head" style={{ left: `${(now / span) * 100}%` }} />
              </div>
              <span className="clock">{fmtTime(now)} <span>/ {fmtTime(span)}</span></span>
              <div className="speed" role="group" aria-label="Playback speed">
                {[1, 2, 4].map((r) => (<button key={r} className={rate === r ? "on" : ""} onClick={() => setSpeed(r)}>{r}x</button>))}
              </div>
            </div>
            <div className="strip" title="Most elevated system each second">
              {result.dominant_system.map((d, k) => (<i key={k} style={{ background: SYS_COLORS[result.systems.findIndex((s) => s.id === d)] }} />))}
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", marginTop: 10, gap: 12, flexWrap: "wrap" }}>
              <span className="tiny">Solid: engagement · dashed: {sys.name} · strip: most elevated system each second</span>
              <div className="speed">
                <button className={relative ? "on" : ""} onClick={() => setRelative(true)}>Change vs clip average</button>
                <button className={!relative ? "on" : ""} onClick={() => setRelative(false)}>Absolute</button>
              </div>
            </div>
          </section>
          <div className="idx">
            {result.indices.map((ix) => (
              <section className="g" key={ix.id} title={ix.about}>
                <h4>{ix.name}</h4>
                <div className="big">{ix.score ?? signed(ix.z)}<small>{ix.score !== null ? "/ 100" : "σ"}</small></div>
                <p className="tiny" style={{ margin: "8px 0 0" }}>now {signed(ix.series[i])} σ</p>
              </section>
            ))}
          </div>
        </div>

        {/* right */}
        <div className="c-col">
          <section className="g">
            <h4>Cortical systems <span className="more">now · {basis}</span></h4>
            <div style={{ marginTop: 10 }}>
              {result.systems.map((s, k) => {
                const z = s.z_series[i];
                const w = clamp(Math.abs(z) / 2.5, 0, 1) * 50;
                return (
                  <button key={s.id} className={`sysrow ${k === active ? "on" : ""}`} onClick={() => setSelected(selected === k ? null : k)} aria-pressed={selected === k}>
                    <span className="nm"><i style={{ background: SYS_COLORS[k] }} /><span>{s.name}<small>{s.short}</small></span></span>
                    <span className="meter"><i className={z < 0 ? "neg" : ""} style={z < 0 ? { right: "50%", width: `${w}%` } : { left: "50%", width: `${w}%` }} /></span>
                    <span className="val">{signed(z, 1)}</span>
                  </button>
                );
              })}
            </div>
            <div className="explain">
              <b>{sys.name}</b> — {sys.function} Average {signed(sys.z)} σ{sys.score !== null ? ` (${sys.score}/100)` : ""}; peaks at{" "}
              <button onClick={() => seek(sys.peak_t)} style={{ textDecoration: "underline", textUnderlineOffset: 3, color: "var(--cream)" }}>{fmtTime(sys.peak_t)}</button>.
              <span className="tiny" style={{ display: "block", marginTop: 6 }}>{sys.ref}</span>
            </div>
          </section>
          <section className="g">
            <h4>Most active areas <span className="more">HCP-MMP 1.0 · clip mean</span></h4>
            <table className="reg"><tbody>
              {result.top_regions.slice(0, 10).map((r) => (
                <tr key={r.hemi + r.area}><td>{r.area} <small>{r.hemi === "L" ? "left" : "right"}{r.system ? ` · ${result.systems.find((s) => s.id === r.system)?.name}` : ""}</small></td><td>{r.mean.toFixed(3)}</td></tr>
              ))}
            </tbody></table>
          </section>
        </div>
      </div>

      {result.moments.length > 0 && (
        <>
          <div className="section-h"><h3>Moments</h3><span className="tiny">Where the engagement curve peaks and sags, with the systems that moved most.</span></div>
          <div className="moments">
            {result.moments.map((m, k) => (
              <button className="moment" key={k} onClick={() => { seek(m.t); window.scrollTo({ top: 0, behavior: "smooth" }); }}>
                {result.has_thumbs && <img src={thumbUrl(id, m.t)} alt="" loading="lazy" />}
                <div className="in">
                  <div className="hd"><span>{fmtTime(m.t)}</span><span className={`badge ${m.type}`}>{m.type === "peak" ? "Peak" : "Dip"} · {signed(m.engagement_z, 1)} σ</span></div>
                  <ul>{m.drivers.map((d) => (<li key={d.id}><span>{d.name}</span><span>{signed(d.delta, 1)} σ</span></li>))}</ul>
                  {m.words && <q>{m.words}</q>}
                </div>
              </button>
            ))}
          </div>
        </>
      )}
      <p className="note">
        Predicted by {result.model.name} on {result.model.space} ({result.model.vertices.toLocaleString()} cortical vertices, one map per second, shifted to stimulus time) in {result.compute_seconds}s.
        {result.kind === "video" && (result.model.video_stride ?? 1) > 1 ? ` The video encoder ran every ${(result.model.video_stride! / 2).toFixed(0)} s rather than every 0.5 s to keep run time practical. ` : " "}
        Values are in units of standardised BOLD; σ scores are {result.norms ? `relative to a reference set of ${result.norms.n_clips} clips (${result.norms.n_seconds.toLocaleString()} seconds)` : "relative to this clip only, because no reference set is loaded"}.
        {isImage ? " Stills score low against a reference set made of videos; compare stills with each other. " : ""}
        This is a model’s prediction for an average brain, cortex only. The indices are fixed weighted sums and have not been validated against watch time or clicks. <a href="/method">Method and limits</a>.
      </p>
    </>
  );
}
