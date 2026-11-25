"use client";

import { useEffect, useState } from "react";
import type { Job } from "@/lib/types";

const STAGES: [string, string][] = [
  ["queued", "Waiting for the GPU"],
  ["preparing", "Preparing media"],
  ["transcribing", "Transcribing speech"],
  ["predicting", "Extracting features and predicting cortex"],
  ["analysing", "Mapping regions and scoring"],
];

export default function Progress({ job, error }: { job: Job | null; error: string }) {
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((x) => x + 1), 1000); return () => clearInterval(t); }, []);
  const stage = job?.stage === "reading" ? "transcribing" : job?.stage ?? "queued";
  const at = STAGES.findIndex(([k]) => k === stage);
  const elapsed = job?.started_at ? Math.max(0, Math.round(Date.now() / 1000 - job.started_at)) : 0;
  const failed = job?.status === "failed";
  return (
    <div className="center">
      {!failed && !error && <div className="spinner" />}
      {job?.status === "running" && job.eta_seconds ? <div className="bar" style={{ width: 260 }}><i style={{ width: `${Math.min(97, (elapsed / job.eta_seconds) * 100)}%` }} /></div> : null}
      <h1 className="c-title">{failed ? "Scan failed" : job ? job.title : "Opening scan"}</h1>
      {error ? <p className="err" role="alert" style={{ maxWidth: 520 }}>{error}</p> : (
        <>
          <p className="c-sub" style={{ margin: 0 }}>
            {job?.status === "queued" ? `In line${job.position ? ` · ${job.position} ahead` : ""}` : job?.status === "running" ? `Running · ${Math.floor(elapsed / 60)}:${String(elapsed % 60).padStart(2, "0")} elapsed${job.eta_seconds ? ` of about ${Math.max(1, Math.round(job.eta_seconds / 60))} min` : ""}` : "Connecting…"}
          </p>
          <div className="steps">
            {STAGES.map(([k, label], i) => (<div key={k} className={i < at ? "done" : i === at ? "now" : ""}>{label}</div>))}
          </div>
          <p className="tiny" style={{ maxWidth: 440 }}>Longer videos take longer: the video encoder reads every second of footage. You can close this tab and come back to this link.</p>
        </>
      )}
      {(failed || error) && <a className="chip btnlike" href="/analyze">Start another scan</a>}
    </div>
  );
}
