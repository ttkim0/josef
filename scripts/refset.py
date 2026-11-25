"""Assemble the reference clip set used for score norms.

Searches Wikimedia Commons for freely licensed videos in a spread of genres,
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
    "interview english", "lecture english", "cooking demonstration", "football match highlights",
    "live concert", "wildlife documentary", "city timelapse", "news report english",
    "how to tutorial english", "dance performance", "television commercial", "animated short film",
    "public speech english", "surfing", "product review english", "street food",
]


def search(query: str) -> dict | None:
    r = requests.get("https://commons.wikimedia.org/w/api.php", headers=UA, timeout=30, params={
        "action": "query", "format": "json", "generator": "search", "gsrnamespace": 6, "gsrlimit": 25,
        "gsrsearch": f"filetype:video {query}", "prop": "videoinfo",
        "viprop": "url|size|extmetadata|derivatives", "viurlwidth": 854})
    pages = sorted(r.json().get("query", {}).get("pages", {}).values(), key=lambda p: p.get("index", 0))
    for p in pages:
        vi = (p.get("videoinfo") or [{}])[0]
        dur = float(vi.get("duration") or 0)
        lic = vi.get("extmetadata", {}).get("LicenseShortName", {}).get("value", "")
        if not (70 <= dur <= 1500) or not lic:
            continue
        if not any(k in lic for k in ("CC", "Public domain", "PD")):
            continue
        # prefer a 480p transcode over the original upload
        url = vi["url"]
        for d in vi.get("derivatives", []):
            if d.get("transcodekey", "").startswith("480p") and d.get("src"):
                url = d["src"]
                break
        return {"title": p["title"].replace("File:", ""), "url": url, "duration": dur, "license": lic,
                "page": vi.get("descriptionurl", "")}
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
        if path.exists():
            manifest.append({"query": name, "title": name, "license": lic, "page": page,
                             "job": submit(path, f"ref: {name}")})
    for i, q in enumerate(QUERIES):
        try:
            hit = search(q)
            if not hit:
                print("no result for", q)
                continue
            raw = OUT / f"raw{i:02d}"
            seg = OUT / f"ref{i:02d}.mp4"
            with requests.get(hit["url"], headers=UA, stream=True, timeout=120) as r:
                r.raise_for_status()
                with open(raw, "wb") as f:
                    for chunk in r.iter_content(1 << 20):
                        f.write(chunk)
            start = max(0.0, min(hit["duration"] * 0.15, hit["duration"] - SEGMENT - 1))
            subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-ss", f"{start:.1f}", "-i", str(raw), "-t", str(SEGMENT),
                            "-vf", "scale='min(854,iw)':-2", "-c:v", "libx264", "-preset", "veryfast", "-crf", "23",
                            "-c:a", "aac", "-b:a", "128k", str(seg)], check=True)
            raw.unlink()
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
