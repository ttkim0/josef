"""Assemble the reference clip set used for score norms.

Searches the Internet Archive for freely licensed videos in a spread of genres,
cuts one 60-second segment from each, and submits them to the local worker as
"ref: ..." scans. Run on the GPU pod, then run backend/calibrate.py.

    python refset.py            # submit everything
"""
import json
import os
import subprocess
import sys
import time
from pathlib import Path

import requests

API = os.getenv("JOSEF_API", "http://localhost:8000")
OUT = Path(os.getenv("JOSEF_REF", "/workspace/ref"))
UA = {"User-Agent": "JosefReferenceSet/0.1 (research prototype; contact via github.com/ttkim0/josef)"}
SEGMENT = 60
QUERIES = [
    "vlog", "interview", "cooking", "tutorial", "product review", "gameplay", "music video", "sports highlights",
    "travel", "news report", "lecture", "commercial", "animation short", "documentary nature", "comedy sketch", "unboxing",
]


def _seconds(v) -> float:
    try:
        if isinstance(v, str) and ":" in v:
            parts = [float(x) for x in v.split(":")]
            return sum(x * 60 ** i for i, x in enumerate(reversed(parts)))
        return float(v)
    except Exception:
        return 0.0


def search(query: str) -> dict | None:
    """Most-downloaded Creative Commons / public-domain video on archive.org for a query."""
    r = requests.get("https://archive.org/advancedsearch.php", headers=UA, timeout=60, params={
        "q": f'mediatype:movies AND (licenseurl:*creativecommons* OR licenseurl:*publicdomain*) AND ({query})',
        "fl[]": ["identifier", "title", "licenseurl"], "rows": 12, "sort[]": "downloads desc", "output": "json"})
    for doc in r.json().get("response", {}).get("docs", []):
        meta = requests.get(f"https://archive.org/metadata/{doc['identifier']}", headers=UA, timeout=60).json()
        best = None
        for f in meta.get("files", []):
            name = f.get("name", "")
            dur = _seconds(f.get("length", 0))
            size = float(f.get("size") or 0)
            if name.lower().endswith(".mp4") and 80 <= dur <= 3 * 3600 and size < 1.5e9:
                if best is None or size < best[2]:
                    best = (name, dur, size)
        if best:
            return {"title": str(doc.get("title", doc["identifier"]))[:120], "duration": best[1],
                    "url": f"https://archive.org/download/{doc['identifier']}/{requests.utils.quote(best[0])}",
                    "license": doc.get("licenseurl", ""), "page": f"https://archive.org/details/{doc['identifier']}"}
        time.sleep(0.5)
    return None


def submit(path: Path, title: str) -> str:
    size = path.stat().st_size
    j = requests.post(f"{API}/api/jobs", json={"filename": path.name, "size": size, "title": title}).json()
    off = 0
    with open(path, "rb") as f:
        while off < size:
            r = requests.put(f"{API}/api/jobs/{j['id']}/chunks/{off}", data=f.read(j["chunk"]))
            r.raise_for_status()
            off = r.json()["received"]
    requests.post(f"{API}/api/jobs/{j['id']}/start").raise_for_status()
    return j["id"]


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    manifest = []
    extra = [("Sintel trailer", OUT / "sintel.mp4", "CC BY 3.0, Blender Foundation", "https://durian.blender.org/")]
    for name, path, lic, page in extra:
        if path.exists() and "--skip-extra" not in sys.argv:
            manifest.append({"query": name, "title": name, "license": lic, "page": page,
                             "job": submit(path, f"ref: {name}")})
    for i, q in enumerate(QUERIES):
        try:
            hit = search(q)
            if not hit:
                print("no result for", q)
                continue
            seg = OUT / f"ref{i:02d}.mp4"
            start = max(0.0, min(hit["duration"] * 0.15, hit["duration"] - SEGMENT - 1))
            # ffmpeg seeks over HTTP, so only the segment is downloaded
            subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-user_agent", UA["User-Agent"], "-ss", f"{start:.1f}",
                            "-i", hit["url"], "-t", str(SEGMENT), "-vf", "scale='min(854,iw)':-2", "-c:v", "libx264",
                            "-preset", "veryfast", "-crf", "23", "-c:a", "aac", "-b:a", "128k", str(seg)],
                           check=True, timeout=600)
            hit.update(query=q, start=round(start, 1), job=submit(seg, f"ref: {q}"))
            manifest.append(hit)
            print("queued", q, "->", hit["title"], hit["license"], flush=True)
            time.sleep(1)
        except Exception as e:
            print("failed", q, repr(e)[:200], flush=True)
    (OUT / "manifest.json").write_text(json.dumps(manifest, indent=1))
    print(len(manifest), "clips queued")


if __name__ == "__main__":
    main()
