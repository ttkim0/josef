"""Build the reference norms that scores are expressed against.

Runs every finished scan in the data folder whose title starts with "ref:"
(or every job id passed on the command line) and pools the per-second system
activity into atlas/norms.json.

    python calibrate.py                # all jobs titled "ref: ..."
    python calibrate.py <job_id> ...   # specific jobs
"""
import json
import os
import sys
import time
from pathlib import Path

import numpy as np

import analysis

JOBS = Path(os.getenv("JOSEF_DATA", "/workspace/josef-data")) / "jobs"


def main():
    wanted = set(sys.argv[1:])
    series, used = [], []
    for d in sorted(JOBS.iterdir()):
        try:
            job = json.loads((d / "job.json").read_text())
        except Exception:
            continue
        if job.get("status") != "done" or not (d / "systems.npy").exists():
            continue
        if wanted and job["id"] not in wanted:
            continue
        if not wanted and not job.get("title", "").lower().startswith("ref:"):
            continue
        s = np.load(d / "systems.npy")
        series.append(s)
        used.append({"id": job["id"], "title": job["title"], "seconds": int(s.shape[0])})
    if len(series) < 3:
        raise SystemExit(f"Need at least 3 reference clips, found {len(series)}")
    norms = analysis.build_norms(series, version=time.strftime("ref-%Y%m%d"))
    norms["clips"] = used
    print(json.dumps(norms, indent=1))


if __name__ == "__main__":
    main()
