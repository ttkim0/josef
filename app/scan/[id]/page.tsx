"use client";

import { useParams } from "next/navigation";
import ConsoleTop from "@/components/ConsoleTop";
import Progress from "@/components/Progress";
import ScanViewer from "@/components/ScanViewer";
import { useLayout } from "@/components/AmbientBrain";
import { fmtTime, isExample } from "@/lib/api";
import { useScan } from "@/lib/useScan";

export default function ScanPage() {
  const { id } = useParams<{ id: string }>();
  const layout = useLayout();
  const { job, result, frames, error, title } = useScan(id);
  const ready = result && frames && layout;
  return (
    <div className="c-body">
      <div className="c-wrap">
        <ConsoleTop crumb={<>Scan – <b>{title || "…"}</b></>}>
          {result && <span className="chip">{result.kind} · <b>{fmtTime(result.duration)}</b></span>}
          {result && <a className="chip btnlike" href={`/compare?a=${id}`}>Compare with…</a>}
          {isExample(id) && <span className="chip live">Saved example</span>}
        </ConsoleTop>
        {ready ? <ScanViewer id={id} result={result} frames={frames} layout={layout} title={title} created={job?.created_at} /> : <Progress job={job} error={error} />}
      </div>
    </div>
  );
}
