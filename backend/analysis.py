"""Turn TRIBE v2 cortical predictions into region, system and score summaries.

Everything in here is plain numpy so it can be tested without a GPU.

preds: (T, 20484) float array, one row per second of stimulus, fsaverage5
       vertices (left hemisphere first). Units are those of the model's
       training targets (standardised BOLD).
"""
from __future__ import annotations

import json
import math
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
ATLAS = np.load(HERE / "atlas" / "atlas.npz")
META = json.loads((HERE / "atlas" / "systems.json").read_text())
SYSTEMS = META["systems"]
REGIONS = META["regions"]
YEO7 = META["yeo7"]
NORMS_PATH = HERE / "atlas" / "norms.json"
N_VERTICES = 20484

# Composite indices. Weights are a transparent v0 heuristic, not a fitted model.
# They live in atlas/indices.json so the website's method page shows the same numbers.
_IDX = json.loads((HERE / "atlas" / "indices.json").read_text())
INDICES = _IDX["indices"]
ENGAGEMENT_WEIGHTS = _IDX["engagement"]
ONSET = _IDX["onset"]


def load_norms() -> dict | None:
    if NORMS_PATH.exists():
        return json.loads(NORMS_PATH.read_text())
    return None


def _phi(z: float) -> float:
    return 0.5 * (1.0 + math.erf(z / math.sqrt(2.0)))


def _r(a, nd=3):
    return [round(float(x), nd) for x in np.asarray(a).ravel()]


def _group_mean(preds: np.ndarray, labels: np.ndarray, n: int, start: int = 0) -> np.ndarray:
    """Mean over vertices for each label in [start, start+n). Returns (T, n)."""
    out = np.zeros((preds.shape[0], n), dtype=np.float32)
    for i in range(n):
        m = labels == (i + start)
        if m.any():
            out[:, i] = preds[:, m].mean(axis=1)
    return out


def system_series(preds: np.ndarray) -> np.ndarray:
    return _group_mean(preds, ATLAS["system"], len(SYSTEMS))


def cell_frames(preds: np.ndarray) -> tuple[np.ndarray, float]:
    """Dot-matrix brain frames: (T, n_cells) uint8, 128 = zero, symmetric scale."""
    indptr, verts = ATLAS["cell_indptr"], ATLAS["cell_vertices"]
    sums = np.add.reduceat(preds[:, verts], indptr[:-1], axis=1)
    counts = np.diff(indptr)
    cells = sums / counts
    vmax = float(np.percentile(np.abs(cells), 99.5)) or 1.0
    q = np.clip(cells / vmax, -1, 1) * 127 + 128
    return q.astype(np.uint8), vmax


def _smooth(x: np.ndarray, k: int = 3) -> np.ndarray:
    if len(x) < k:
        return x.copy()
    pad = k // 2
    xp = np.pad(x, pad, mode="edge")
    return np.convolve(xp, np.ones(k) / k, mode="valid")


def _extrema(x: np.ndarray, n: int, sign: int, min_gap: int, floor: float) -> list[int]:
    """Indices of the n strongest local maxima (sign=1) or minima (sign=-1).

    A candidate must stand at least `floor` above (below) the clip median, so
    small wobbles are not reported as moments.
    """
    y = sign * (x - np.median(x))
    cand = [i for i in range(1, len(y) - 1) if y[i] >= y[i - 1] and y[i] > y[i + 1] and y[i] >= floor]
    cand.sort(key=lambda i: -y[i])
    chosen: list[int] = []
    for i in cand:
        if all(abs(i - j) >= min_gap for j in chosen):
            chosen.append(i)
        if len(chosen) == n:
            break
    return sorted(chosen)


def analyze(preds: np.ndarray, times: np.ndarray | None = None,
            words: list[dict] | None = None, kind: str = "video") -> dict:
    preds = np.asarray(preds, dtype=np.float32)
    assert preds.ndim == 2 and preds.shape[1] == N_VERTICES, preds.shape
    T = preds.shape[0]
    times = np.arange(T, dtype=float) if times is None else np.asarray(times, dtype=float)
    norms = load_norms()

    sys_ts = system_series(preds)                                   # (T, S)
    yeo_ts = _group_mean(preds, ATLAS["yeo"], 7, start=1)           # (T, 7)
    reg_ts = _group_mean(preds, ATLAS["glasser"], 360, start=1)     # (T, 360)

    # --- standardise each system against the reference set (or the clip itself)
    if norms:
        mu = np.array([norms["systems"][s["id"]]["mean"] for s in SYSTEMS])
        sd = np.array([norms["systems"][s["id"]]["sd"] for s in SYSTEMS])
        basis = "reference"
    else:
        mu, sd = sys_ts.mean(0), sys_ts.std(0) + 1e-6
        basis = "within-clip"
    sys_z = (sys_ts - mu) / sd                                      # (T, S)
    sid = {s["id"]: i for i, s in enumerate(SYSTEMS)}

    systems = []
    for i, s in enumerate(SYSTEMS):
        z_mean = float(sys_z[:, i].mean())
        pk = int(np.argmax(sys_ts[:, i]))
        systems.append({
            "id": s["id"], "name": s["name"], "short": s["short"],
            "function": s["function"], "ref": s["ref"],
            "mean": round(float(sys_ts[:, i].mean()), 4),
            "peak": round(float(sys_ts[pk, i]), 4), "peak_t": float(times[pk]),
            "z": round(z_mean, 3),
            "score": round(100 * _phi(z_mean)) if norms else None,
            "series": _r(sys_ts[:, i]), "z_series": _r(sys_z[:, i], 2),
        })

    # --- composite indices
    idx_z = {}
    for key, spec in INDICES.items():
        idx_z[key] = sum(w * sys_z[:, sid[k]] for k, w in spec["parts"].items())
    eng = sum(w * idx_z[k] for k, w in ENGAGEMENT_WEIGHTS.items())
    indices = []
    for key, spec in INDICES.items():
        zm = float(idx_z[key].mean())
        indices.append({"id": key, "name": spec["name"], "about": spec["about"],
                        "parts": spec["parts"], "z": round(zm, 3),
                        "score": round(100 * _phi(zm)) if norms else None,
                        "series": _r(idx_z[key], 2)})

    eng_s = _smooth(eng, 5)
    hook_n = max(1, min(5, T))
    onset_n = max(1, min(int(ONSET["seconds"]), T))
    onset = float(sum(w * sys_z[:onset_n, sid[k]].mean() for k, w in ONSET["parts"].items()))
    ref_med = 0.0  # z = 0 is the reference-set average
    summary = {
        "engagement_z": round(float(eng.mean()), 3),
        "engagement": round(100 * _phi(float(eng.mean()))) if norms else None,
        "hook_z": round(float(eng[:hook_n].mean()), 3),
        "hook": round(100 * _phi(float(eng[:hook_n].mean()))) if norms else None,
        "hook_seconds": hook_n,
        "onset_affect_z": round(onset, 3) if norms else None,
        "onset_seconds": onset_n,
        "hold": round(100 * float((eng_s > ref_med).mean())) if norms else None,
        "peak_z": round(float(np.percentile(eng, 95)), 3),
        "volatility": round(float(eng.std()), 3),
        "momentum": round(float(eng[-max(1, T // 3):].mean() - eng[:max(1, T // 3)].mean()), 3),
        "basis": basis,
    }

    # --- top regions (HCP-MMP1 areas)
    reg_mean = reg_ts.mean(0)
    order = np.argsort(-reg_mean)[:14]
    system_of_region = {}
    for i, s in enumerate(SYSTEMS):
        for r in s["regions"]:
            system_of_region.setdefault(r, s["id"])
    top_regions = []
    for j in order:
        name = REGIONS[j + 1]
        hemi, area = name.split("_", 1)
        pk = int(np.argmax(reg_ts[:, j]))
        top_regions.append({"area": area, "hemi": hemi, "mean": round(float(reg_mean[j]), 4),
                            "peak_t": float(times[pk]), "system": system_of_region.get(area)})

    # --- moments: where engagement peaks and where it sags
    moments = []
    if T >= 12:
        gap = max(5, T // 20)
        n_each = 3 if T < 90 else 5
        floor = 0.5 * float(eng_s.std())
        centred = sys_z - sys_z.mean(0)
        for sign, label in ((1, "peak"), (-1, "dip")):
            for i in _extrema(eng_s, n_each, sign, gap, floor):
                lo, hi = max(0, i - 1), min(T, i + 2)
                dev = centred[lo:hi].mean(0)
                drivers = np.argsort(-sign * dev)[:3]
                said = ""
                if words:
                    said = " ".join(w["text"] for w in words
                                    if times[i] - 2.5 <= w["start"] <= times[i] + 2.5).strip()
                moments.append({
                    "type": label, "t": float(times[i]), "index": int(i),
                    "engagement_z": round(float(eng_s[i]), 2),
                    "drivers": [{"id": SYSTEMS[d]["id"], "name": SYSTEMS[d]["name"],
                                 "delta": round(float(dev[d]), 2)} for d in drivers],
                    "words": said[:240],
                })
        moments.sort(key=lambda m: m["t"])

    dominant = [SYSTEMS[int(k)]["id"] for k in np.argmax(sys_z - sys_z.mean(0), axis=1)]

    return {
        "kind": kind, "n_seconds": T, "times": _r(times, 2),
        "summary": summary, "indices": indices, "systems": systems,
        "networks": [{"name": YEO7[i], "mean": round(float(yeo_ts[:, i].mean()), 4),
                      "series": _r(yeo_ts[:, i])} for i in range(7)],
        "engagement_series": _r(eng, 2), "engagement_smooth": _r(eng_s, 2),
        "dominant_system": dominant, "top_regions": top_regions, "moments": moments,
        "weights": {"engagement": ENGAGEMENT_WEIGHTS,
                    "indices": {k: v["parts"] for k, v in INDICES.items()}, "onset": ONSET["parts"]},
        "norms": ({"n_clips": norms["n_clips"], "n_seconds": norms["n_seconds"],
                   "version": norms.get("version")} if norms else None),
        "global": {"mean": round(float(preds.mean()), 4), "sd": round(float(preds.std()), 4)},
    }


def build_norms(per_clip_system_series: list[np.ndarray], version: str) -> dict:
    """Reference distribution: every second of every reference clip, per system."""
    allsec = np.concatenate(per_clip_system_series, axis=0)
    return {
        "version": version, "n_clips": len(per_clip_system_series), "n_seconds": int(allsec.shape[0]),
        "systems": {s["id"]: {"mean": float(allsec[:, i].mean()), "sd": float(allsec[:, i].std() + 1e-6)}
                    for i, s in enumerate(SYSTEMS)},
    }
