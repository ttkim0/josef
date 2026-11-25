export type Kind = "video" | "image" | "audio";

export interface SystemResult {
  id: string; name: string; short: string; function: string; ref: string;
  mean: number; peak: number; peak_t: number; z: number; score: number | null;
  series: number[]; z_series: number[];
}
export interface IndexResult { id: string; name: string; about: string; parts: Record<string, number>; z: number; score: number | null; series: number[] }
export interface Moment { type: "peak" | "dip"; t: number; index: number; engagement_z: number; drivers: { id: string; name: string; delta: number }[]; words: string }
export interface Summary {
  engagement_z: number; engagement: number | null; hook_z: number; hook: number | null; hook_seconds: number;
  hold: number | null; onset_affect_z?: number | null; onset_seconds?: number; peak_z: number; volatility: number; momentum: number; basis: string;
}
export interface ScanResult {
  kind: Kind; n_seconds: number; times: number[]; summary: Summary; indices: IndexResult[]; systems: SystemResult[];
  networks: { name: string; mean: number; series: number[] }[];
  engagement_series: number[]; engagement_smooth: number[]; dominant_system: string[];
  top_regions: { area: string; hemi: string; mean: number; peak_t: number; system: string | null }[];
  moments: Moment[]; weights: { engagement: Record<string, number>; indices: Record<string, Record<string, number>> };
  norms: { n_clips: number; n_seconds: number; version?: string } | null;
  media: string; duration: number; width?: number; height?: number;
  frames: { n: number; cells: number; vmax: number };
  words: { text: string; start: number; end: number }[]; has_thumbs: boolean;
  model: { name: string; text_encoder: string; space: string; vertices: number; video_stride?: number };
  compute_seconds: number; title?: string;
}
export interface Job {
  id: string; title: string; label?: string; kind: Kind; status: "uploading" | "queued" | "running" | "done" | "failed";
  stage: string; error?: string; created_at: number; started_at?: number; stage_at?: number; finished_at?: number;
  duration?: number; n_seconds?: number; summary?: Summary; compute_seconds?: number; position?: number; now?: number; media_seconds?: number; eta_seconds?: number;
}
export interface Health {
  ok: boolean; model_loaded: boolean; model_error: string | null; queue: number; running: string | null;
  gpu: { name: string; free_gb: number; total_gb: number } | null; norms: boolean;
  limits: { max_seconds: number; max_bytes: number; chunk: number };
}
export interface BrainLayout {
  cell_mm: number; n_cells: number;
  views: { id: string; w: number; h: number; cells: [number, number, number, number][] }[];
  systems: { id: string; name: string; short: string; function: string; ref: string }[];
}
export interface SavedScan { id: string; title: string; kind: Kind; created: number; label?: string }
