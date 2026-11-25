// Origin of the GPU worker (FastAPI on a RunPod pod). Override with NEXT_PUBLIC_JOSEF_API.
export const API_URL = (process.env.NEXT_PUBLIC_JOSEF_API || "https://hg42so4p8ohkd6-8000.proxy.runpod.net").replace(/\/$/, "");

// Bundled, pre-computed scans that load without the GPU worker.
export const EXAMPLES: { id: string; title: string; kind: "video" | "image" | "audio"; note: string }[] = [
  { id: "ex-sintel", title: "Sintel trailer", kind: "video", note: "52 s · © Blender Foundation, CC BY 3.0" },
  { id: "ex-still-a", title: "Sintel still A", kind: "image", note: "thumbnail test" },
  { id: "ex-still-b", title: "Sintel still B", kind: "image", note: "thumbnail test" },
];
