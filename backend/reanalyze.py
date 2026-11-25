"""Re-run the analysis for finished scans from their stored predictions.

Use after changing atlas/norms.json, the system definitions or the index weights.

    python reanalyze.py            # every finished scan
    python reanalyze.py <job_id>   # specific scans
"""
import json
import os
import sys
from pathlib import Path

import pipeline

JOBS = Path(os.getenv("JOSEF_DATA", "/workspace/josef-data")) / "jobs"

for d in sorted(JOBS.iterdir()):
    if sys.argv[1:] and d.name not in sys.argv[1:]:
        continue
    try:
        r = pipeline.reanalyze(d)
    except Exception as e:  # keep going; report at the end
        print(d.name, "failed:", e)
        continue
    if r is None:
        continue
    job = json.loads((d / "job.json").read_text())
    job["summary"] = r["summary"]
    (d / "job.json").write_text(json.dumps(job))
    print(d.name, job.get("title", "")[:40], r["summary"].get("engagement"))
