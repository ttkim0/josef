"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import ConsoleTop, { useHealth, WorkerChip } from "@/components/ConsoleTop";
import { forgetScan, savedScans, saveScan, uploadAndStart } from "@/lib/api";
import { EXAMPLES } from "@/lib/config";
import type { Kind, SavedScan } from "@/lib/types";

const ACCEPT = ".mp4,.mov,.mkv,.webm,.avi,.m4v,.png,.jpg,.jpeg,.webp,.gif,.bmp,.wav,.mp3,.flac,.ogg,.m4a,.aac";
const kindOf = (name: string): Kind => (/\.(png|jpe?g|webp|gif|bmp)$/i.test(name) ? "image" : /\.(wav|mp3|flac|ogg|m4a|aac)$/i.test(name) ? "audio" : "video");
const mb = (n: number) => (n >= 2 ** 30 ? `${+(n / 2 ** 30).toFixed(1)} GB` : n >= 2 ** 20 ? `${(n / 2 ** 20).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

function Drop({ label, file, onFile }: { label: string; file: File | null; onFile: (f: File) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  return (
    <div className={`drop ${over ? "over" : ""}`} role="button" tabIndex={0}
      onClick={() => input.current?.click()} onKeyDown={(e) => e.key === "Enter" && input.current?.click()}
      onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); const f = e.dataTransfer.files[0]; if (f) onFile(f); }}>
      <input ref={input} type="file" accept={ACCEPT} hidden onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])} />
      <span className="tiny">{label}</span>
      {file ? (<><strong className="file">{file.name}</strong><span className="tiny">{kindOf(file.name)} · {mb(file.size)} · click to replace</span></>)
        : (<><strong>Drop a file, or click to choose</strong><span className="tiny">Video, image or audio</span></>)}
    </div>
  );
}

function Analyze() {
  const router = useRouter();
  const params = useSearchParams();
  const health = useHealth(15000);
  const [mode, setMode] = useState<"single" | "ab">(params.get("mode") === "ab" ? "ab" : "single");
  const [a, setA] = useState<File | null>(null);
  const [b, setB] = useState<File | null>(null);
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState("");
  const [scans, setScans] = useState<SavedScan[]>([]);
  useEffect(() => setScans(savedScans()), []);

  const ready = health?.model_loaded && (mode === "single" ? !!a : !!a && !!b);
  const limit = health?.limits;

  async function run() {
    if (!a) return;
    setBusy(true); setError(""); setProgress(0);
    try {
      const files = mode === "ab" && b ? [a, b] : [a];
      for (const f of files) if (limit && f.size > limit.max_bytes) throw new Error(`${f.name} is larger than ${mb(limit.max_bytes)}.`);
      const total = files.reduce((s, f) => s + f.size, 0);
      let done = 0;
      const ids: string[] = [];
      for (let i = 0; i < files.length; i++) {
        const f = files[i];
        const label = mode === "ab" ? (i === 0 ? "A" : "B") : "";
        const t = (title.trim() || f.name.replace(/\.[^.]+$/, "")) + (mode === "ab" ? ` (${label})` : "");
        const id = await uploadAndStart(f, { title: t, label }, (p) => setProgress((done + p * f.size) / total));
        done += f.size;
        saveScan({ id, title: t, kind: kindOf(f.name), created: Date.now(), label });
        ids.push(id);
      }
      router.push(ids.length === 2 ? `/compare?a=${ids[0]}&b=${ids[1]}` : `/scan/${ids[0]}`);
    } catch (e) {
      setError(e instanceof Error && e.message !== "Failed to fetch" ? e.message : "Could not reach the GPU worker. Check that it is running, then try again.");
      setBusy(false);
    }
  }

  return (
    <div className="c-body">
      <div className="c-wrap">
        <ConsoleTop crumb={<>Console – <b>New scan</b></>} active="/analyze"><WorkerChip health={health} /></ConsoleTop>
        <div className="two">
          <section className="g glow" style={{ padding: "clamp(20px, 3vw, 40px)" }}>
            <h1 className="c-title">New cortical scan</h1>
            <p className="c-sub">Upload a cut. Josef predicts the cortical response for every second of it.</p>
            <div style={{ margin: "26px 0 18px" }} className="seg" role="tablist">
              <button role="tab" aria-selected={mode === "single"} className={mode === "single" ? "on" : ""} onClick={() => setMode("single")}>Single scan</button>
              <button role="tab" aria-selected={mode === "ab"} className={mode === "ab" ? "on" : ""} onClick={() => setMode("ab")}>A / B scan</button>
            </div>
            {mode === "single" ? <Drop label="Stimulus" file={a} onFile={setA} /> : (
              <div className="ab"><Drop label="Version A" file={a} onFile={setA} /><Drop label="Version B" file={b} onFile={setB} /></div>
            )}
            <div style={{ display: "flex", gap: 12, marginTop: 16, flexWrap: "wrap" }}>
              <input className="field" style={{ flex: 1, minWidth: 220 }} placeholder="Scan name (optional)" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={100} aria-label="Scan name" />
              <button className="chip solid" style={{ height: 48, padding: "0 28px", opacity: ready && !busy ? 1 : 0.45 }} disabled={!ready || busy} onClick={run}>
                {busy ? `Uploading ${Math.round(progress * 100)}%` : mode === "ab" ? "Scan both" : "Start scan"}
              </button>
            </div>
            {busy && <div className="bar" style={{ marginTop: 14 }}><i style={{ width: `${progress * 100}%` }} /></div>}
            {error && <p className="err" role="alert">{error}</p>}
            {health === null && <p className="err">The GPU worker is offline, so new scans can’t start right now. Saved examples still open.</p>}
            <p className="note">
              {limit ? `Up to ${Math.round(limit.max_seconds / 60)} minutes and ${mb(limit.max_bytes)} per file. ` : ""}
              Images are shown to the model as a ten-second still. Speech is transcribed in English. One scan runs at a time; others wait in line.
              Uploads are stored on the GPU worker and anyone with a scan’s link can open it.
            </p>
          </section>
          <aside className="c-col">
            <section className="g">
              <h4>Your scans <span className="more">kept in this browser</span></h4>
              <div className="list">
                {scans.length === 0 && <p className="tiny" style={{ margin: "6px 0" }}>Nothing yet. Scans you start here will be listed.</p>}
                {scans.map((s) => (
                  <div className="row" key={s.id}>
                    <a className="t" href={`/scan/${s.id}`} style={{ all: "unset", cursor: "pointer", flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{s.title}</a>
                    <span className="tiny">{s.kind} · {new Date(s.created).toLocaleDateString(undefined, { month: "short", day: "numeric" })}</span>
                    <button className="tiny" aria-label={`Remove ${s.title} from this list`} onClick={() => { forgetScan(s.id); setScans(savedScans()); }}>✕</button>
                  </div>
                ))}
              </div>
            </section>
            {EXAMPLES.length > 0 && (
              <section className="g">
                <h4>Examples <span className="more">real runs, saved</span></h4>
                <div className="list">
                  {EXAMPLES.map((e) => (<a key={e.id} href={`/scan/${e.id}`}><span className="t">{e.title}</span><span className="tiny">{e.note}</span></a>))}
                </div>
              </section>
            )}
          </aside>
        </div>
      </div>
    </div>
  );
}

export default function Page() {
  return <Suspense><Analyze /></Suspense>;
}
