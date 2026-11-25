"use client";

import { useEffect, useState } from "react";
import { getFrames, getJob, getResult, isExample } from "./api";
import { EXAMPLES } from "./config";
import type { Job, ScanResult } from "./types";

export interface ScanState { job: Job | null; result: ScanResult | null; frames: Uint8Array | null; error: string; title: string }

/** Follows a scan from queue to result. Examples load straight from the site. */
export function useScan(id: string | null): ScanState {
  const [state, setState] = useState<ScanState>({ job: null, result: null, frames: null, error: "", title: "" });
  useEffect(() => {
    if (!id) return;
    let live = true, timer: ReturnType<typeof setTimeout>;
    setState({ job: null, result: null, frames: null, error: "", title: "" });
    const load = async (job: Job | null) => {
      const [result, frames] = await Promise.all([getResult(id), getFrames(id)]);
      if (live) setState({ job, result, frames, error: "", title: job?.title ?? result.title ?? EXAMPLES.find((e) => e.id === id)?.title ?? "Scan" });
    };
    const poll = async () => {
      try {
        const job = await getJob(id);
        if (!live) return;
        if (job.status === "done") return void (await load(job));
        setState((s) => ({ ...s, job, title: job.title, error: job.status === "failed" ? job.error || "The scan failed." : "" }));
        if (job.status !== "failed") timer = setTimeout(poll, 2500);
      } catch (e) {
        if (!live) return;
        const msg = e instanceof Error ? e.message : "";
        setState((s) => ({ ...s, error: msg === "Unknown job" ? "This scan doesn’t exist on the GPU worker. It may have been deleted." : "Can’t reach the GPU worker. It may be switched off; retrying…" }));
        if (msg !== "Unknown job") timer = setTimeout(poll, 8000);
      }
    };
    if (isExample(id)) load(null).catch(() => live && setState((s) => ({ ...s, error: "Could not load this example." })));
    else poll();
    return () => { live = false; clearTimeout(timer); };
  }, [id]);
  return state;
}
