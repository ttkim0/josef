import { API_URL, EXAMPLES } from "./config";
import type { BrainLayout, Health, Job, SavedScan, ScanResult } from "./types";

export const isExample = (id: string) => id.startsWith("ex-");
/** Base URL for a scan's files (result.json, frames.bin, media, thumbs). */
export const scanBase = (id: string) => (isExample(id) ? `/examples/${id}` : `${API_URL}/api/jobs/${id}`);
export const thumbUrl = (id: string, second: number) => `${scanBase(id)}/thumbs/${String(Math.max(1, Math.round(second) + 1)).padStart(5, "0")}.jpg`;

async function j<T>(url: string, init?: RequestInit, timeoutMs = 15000): Promise<T> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetch(url, { ...init, signal: ctl.signal });
    if (!r.ok) {
      let detail = `${r.status}`;
      try { detail = (await r.json()).detail || detail; } catch {}
      throw new Error(detail);
    }
    return (await r.json()) as T;
  } finally { clearTimeout(timer); }
}

export const getHealth = () => j<Health>(`${API_URL}/api/health`, { cache: "no-store" }, 8000);
export const getJob = (id: string) => j<Job>(`${API_URL}/api/jobs/${id}`, { cache: "no-store" });

export async function getResult(id: string): Promise<ScanResult> {
  const r = await j<ScanResult>(`${scanBase(id)}/result.json`, undefined, 30000);
  if (isExample(id)) r.title = EXAMPLES.find((e) => e.id === id)?.title;
  return r;
}
export async function getFrames(id: string): Promise<Uint8Array> {
  const r = await fetch(`${scanBase(id)}/frames.bin`);
  if (!r.ok) throw new Error("Could not load brain frames");
  return new Uint8Array(await r.arrayBuffer());
}
let layoutPromise: Promise<BrainLayout> | null = null;
export function getLayout(): Promise<BrainLayout> {
  if (!layoutPromise) layoutPromise = fetch("/brain/cells.json").then((r) => r.json());
  return layoutPromise;
}

/** Upload in chunks (the GPU proxy limits request size), then queue the job. */
export async function uploadAndStart(file: File, opts: { title?: string; label?: string }, onProgress: (f: number) => void): Promise<string> {
  const { id, chunk } = await j<{ id: string; chunk: number }>(`${API_URL}/api/jobs`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ filename: file.name, size: file.size, title: opts.title, label: opts.label }),
  });
  let offset = 0;
  while (offset < file.size) {
    const part = file.slice(offset, offset + chunk);
    let attempt = 0;
    for (;;) {
      try {
        const r = await fetch(`${API_URL}/api/jobs/${id}/chunks/${offset}`, { method: "PUT", body: part });
        if (r.status === 409) { offset = (await r.json()).received; break; }
        if (!r.ok) throw new Error(`Upload failed (${r.status})`);
        offset = (await r.json()).received; break;
      } catch (e) {
        if (++attempt >= 4) throw e;
        await new Promise((res) => setTimeout(res, 1500 * attempt));
      }
    }
    onProgress(offset / file.size);
  }
  await j(`${API_URL}/api/jobs/${id}/start`, { method: "POST" });
  return id;
}

const KEY = "josef.scans";
export function savedScans(): SavedScan[] {
  try { return JSON.parse(localStorage.getItem(KEY) || "[]"); } catch { return []; }
}
export function saveScan(s: SavedScan) {
  try { localStorage.setItem(KEY, JSON.stringify([s, ...savedScans().filter((x) => x.id !== s.id)].slice(0, 60))); } catch {}
}
export function forgetScan(id: string) {
  try { localStorage.setItem(KEY, JSON.stringify(savedScans().filter((x) => x.id !== id))); } catch {}
}

export const fmtTime = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
export const signed = (n: number, d = 2) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${Math.abs(n).toFixed(d)}`;
