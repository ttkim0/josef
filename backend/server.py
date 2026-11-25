"""Josef inference API.

Uploads arrive in chunks, jobs run one at a time on the GPU, and results are
written to disk so they survive restarts.
"""
from __future__ import annotations

import json
import logging
import os
import queue
import re
import shutil
import threading
import time
import traceback
import uuid
from pathlib import Path

from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, PlainTextResponse

import pipeline

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
log = logging.getLogger("josef.server")
for noisy in ("httpx", "httpcore", "neuralset", "urllib3"):
    logging.getLogger(noisy).setLevel(logging.WARNING)

DATA = Path(os.getenv("JOSEF_DATA", "/workspace/josef-data"))
JOBS = DATA / "jobs"
JOBS.mkdir(parents=True, exist_ok=True)
LOG_FILE = Path(os.getenv("JOSEF_LOG", "/workspace/josef.log"))
MAX_BYTES = int(os.getenv("JOSEF_MAX_BYTES", 2 * 1024**3))
CHUNK = 8 * 1024 * 1024
ID_RE = re.compile(r"^[a-f0-9]{16}$")
STARTED = time.time()

app = FastAPI(title="Josef API")
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"],
                   expose_headers=["Content-Range", "Accept-Ranges", "Content-Length"])

engine = pipeline.Engine(DATA / "feature-cache")
jobs_q: "queue.Queue[str]" = queue.Queue()
current = {"id": None}


def job_dir(jid: str) -> Path:
    if not ID_RE.match(jid):
        raise HTTPException(404, "Unknown job")
    d = JOBS / jid
    if not d.exists():
        raise HTTPException(404, "Unknown job")
    return d


def read_job(d: Path) -> dict:
    return json.loads((d / "job.json").read_text())


def write_job(d: Path, job: dict):
    tmp = d / "job.json.tmp"
    tmp.write_text(json.dumps(job))
    tmp.replace(d / "job.json")


def update(d: Path, **kw) -> dict:
    job = read_job(d)
    job.update(kw)
    write_job(d, job)
    return job


def worker():
    try:
        engine.clear_cache()
        engine.load()
    except Exception:
        engine.error = traceback.format_exc()
        log.error("Model failed to load:\n%s", engine.error)
    while True:
        jid = jobs_q.get()
        d = JOBS / jid
        try:
            job = read_job(d)
            current["id"] = jid
            t0 = time.time()
            update(d, status="running", stage="preparing", started_at=t0)
            src = d / job["source"]
            result = pipeline.run_job(engine, d, src, job["kind"],
                                      on_stage=lambda s: update(d, stage=s, stage_at=time.time()),
                                      on_info=lambda info: update(d, **info))
            update(d, status="done", stage="done", finished_at=time.time(),
                   duration=result["duration"], n_seconds=result["n_seconds"],
                   summary=result["summary"], compute_seconds=result["compute_seconds"])
            src.unlink(missing_ok=True)
            log.info("job %s done in %.0fs (%.0fs of media)", jid, time.time() - t0, result["duration"])
        except Exception as e:
            log.error("job %s failed:\n%s", jid, traceback.format_exc())
            msg = str(e).strip().splitlines()[-1][:300] if str(e).strip() else type(e).__name__
            try:
                update(d, status="failed", stage="failed", error=msg, finished_at=time.time())
            except Exception:
                pass
        finally:
            current["id"] = None


@app.on_event("startup")
def startup():
    # Re-queue anything that was waiting or running when the server stopped.
    pending = []
    for d in JOBS.iterdir():
        try:
            job = read_job(d)
        except Exception:
            continue
        if job.get("status") in ("queued", "running"):
            pending.append((job.get("created_at", 0), job["id"]))
            update(d, status="queued", stage="queued")
    for _, jid in sorted(pending):
        jobs_q.put(jid)
    threading.Thread(target=worker, daemon=True).start()


@app.get("/api/health")
def health():
    gpu = None
    try:
        import torch
        if torch.cuda.is_available():
            free, total = torch.cuda.mem_get_info()
            gpu = {"name": torch.cuda.get_device_name(0), "free_gb": round(free / 1e9, 1),
                   "total_gb": round(total / 1e9, 1)}
    except Exception:
        pass
    return {"ok": True, "model_loaded": engine.model is not None, "model_error": engine.error,
            "load_seconds": engine.load_seconds, "queue": jobs_q.qsize(), "running": current["id"],
            "gpu": gpu, "uptime": round(time.time() - STARTED), "norms": pipeline.analysis.load_norms() is not None,
            "limits": {"max_seconds": pipeline.MAX_SECONDS, "max_bytes": MAX_BYTES, "chunk": CHUNK}}


@app.post("/api/jobs")
async def create_job(req: Request):
    body = await req.json()
    filename = os.path.basename(str(body.get("filename", "")))[:200]
    size = int(body.get("size", 0))
    try:
        kind = pipeline.kind_of(filename)
    except ValueError as e:
        raise HTTPException(400, str(e))
    if size <= 0 or size > MAX_BYTES:
        raise HTTPException(400, f"File must be under {MAX_BYTES // 1024**2} MB.")
    jid = uuid.uuid4().hex[:16]
    d = JOBS / jid
    d.mkdir()
    job = {"id": jid, "title": str(body.get("title") or Path(filename).stem)[:120], "filename": filename,
           "kind": kind, "size": size, "received": 0, "status": "uploading", "stage": "uploading",
           "source": "source" + Path(filename).suffix.lower(), "created_at": time.time(),
           "label": str(body.get("label") or "")[:60]}
    write_job(d, job)
    return {"id": jid, "chunk": CHUNK, "kind": kind}


@app.put("/api/jobs/{jid}/chunks/{offset}")
async def upload_chunk(jid: str, offset: int, req: Request):
    d = job_dir(jid)
    job = read_job(d)
    if job["status"] != "uploading":
        raise HTTPException(409, "Upload already finished")
    if offset != job["received"]:
        return JSONResponse({"received": job["received"]}, status_code=409)
    n = 0
    with open(d / job["source"], "ab") as f:
        async for part in req.stream():
            n += len(part)
            if job["received"] + n > job["size"] or n > CHUNK * 2:
                raise HTTPException(413, "Chunk too large")
            f.write(part)
    job = update(d, received=job["received"] + n)
    return {"received": job["received"]}


@app.post("/api/jobs/{jid}/start")
def start_job(jid: str):
    d = job_dir(jid)
    job = read_job(d)
    if job["status"] != "uploading":
        return public(job)
    if job["received"] != job["size"]:
        raise HTTPException(400, f"Upload incomplete: {job['received']} of {job['size']} bytes")
    job = update(d, status="queued", stage="queued", queued_at=time.time())
    jobs_q.put(jid)
    return public(job)


def public(job: dict) -> dict:
    keep = ("id", "title", "label", "kind", "status", "stage", "error", "created_at", "started_at",
            "stage_at", "finished_at", "duration", "n_seconds", "summary", "compute_seconds", "size", "received", "media_seconds", "eta_seconds")
    out = {k: job[k] for k in keep if k in job}
    if job["status"] == "queued":
        out["position"] = sum(1 for j in list(jobs_q.queue) if j != job["id"]) + (1 if current["id"] else 0)
    out["now"] = time.time()
    return out


@app.get("/api/jobs/{jid}")
def get_job(jid: str):
    return public(read_job(job_dir(jid)))


@app.delete("/api/jobs/{jid}")
def delete_job(jid: str):
    d = job_dir(jid)
    if current["id"] == jid:
        raise HTTPException(409, "Job is running")
    shutil.rmtree(d, ignore_errors=True)
    return {"deleted": True}


FILES = {"result.json": "application/json", "frames.bin": "application/octet-stream",
         "media.mp4": "video/mp4", "media.mp3": "audio/mpeg", "poster.jpg": "image/jpeg"}


@app.get("/api/jobs/{jid}/thumbs/{name}")
def get_thumb(jid: str, name: str):
    d = job_dir(jid)
    if not re.match(r"^\d{5}\.jpg$", name) or not (d / "thumbs" / name).exists():
        raise HTTPException(404)
    return FileResponse(d / "thumbs" / name, media_type="image/jpeg",
                        headers={"Cache-Control": "public, max-age=86400"})


@app.get("/api/jobs/{jid}/{name}")
def get_file(jid: str, name: str):
    d = job_dir(jid)
    if name not in FILES or not (d / name).exists():
        raise HTTPException(404)
    return FileResponse(d / name, media_type=FILES[name], headers={"Cache-Control": "public, max-age=3600"})


@app.get("/api/logs", response_class=PlainTextResponse)
def logs(n: int = 200):
    if not LOG_FILE.exists():
        return ""
    lines = LOG_FILE.read_text(errors="replace").splitlines()
    return "\n".join(lines[-min(n, 2000):])
