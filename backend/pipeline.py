"""Media preparation and TRIBE v2 inference."""
from __future__ import annotations

import json
import logging
import os
import shutil
import subprocess
import threading
import time
from pathlib import Path

import numpy as np

import analysis

log = logging.getLogger("josef.pipeline")

IMAGE_EXT = {".png", ".jpg", ".jpeg", ".webp", ".bmp", ".gif"}
AUDIO_EXT = {".wav", ".mp3", ".flac", ".ogg", ".m4a", ".aac"}
VIDEO_EXT = {".mp4", ".mov", ".mkv", ".webm", ".avi", ".m4v"}
IMAGE_SECONDS = 10          # a still is shown for this long
MAX_SECONDS = int(os.getenv("JOSEF_MAX_SECONDS", 45 * 60))
# Same weights as meta-llama/Llama-3.2-3B (the text encoder TRIBE v2 was trained
# with), mirrored without the access gate so the worker needs no token.
TEXT_MODEL = os.getenv("JOSEF_TEXT_MODEL", "unsloth/Llama-3.2-3B")


def stride_for(kind: str, seconds: float) -> int:
    """How many half-second steps share one video-encoder pass (see fast.py)."""
    forced = os.getenv("JOSEF_STRIDE")
    if forced:
        return int(forced)
    if kind == "image":
        return 10_000          # every clip of a still is identical: encode once
    # Measured on a 52 s test clip against stride 1: stride 2 gives a median
    # per-vertex correlation of 0.999 (every system >= 0.996); stride 4 gives
    # 0.986 (every system >= 0.960). So 2 is the default and 4 is for long videos.
    return 2 if seconds <= 5 * 60 else 4


def kind_of(filename: str) -> str:
    ext = Path(filename).suffix.lower()
    if ext in IMAGE_EXT:
        return "image"
    if ext in AUDIO_EXT:
        return "audio"
    if ext in VIDEO_EXT:
        return "video"
    raise ValueError(f"Unsupported file type: {ext or 'unknown'}")


def _run(cmd: list[str]) -> str:
    p = subprocess.run(cmd, capture_output=True, text=True)
    if p.returncode != 0:
        raise RuntimeError(f"{cmd[0]} failed: {p.stderr[-800:]}")
    return p.stdout


def probe(path: Path) -> dict:
    out = json.loads(_run(["ffprobe", "-v", "error", "-print_format", "json",
                           "-show_format", "-show_streams", str(path)]))
    streams = out.get("streams", [])
    v = next((s for s in streams if s.get("codec_type") == "video"), None)
    a = next((s for s in streams if s.get("codec_type") == "audio"), None)
    dur = float(out.get("format", {}).get("duration") or 0)
    return {"duration": dur, "has_video": v is not None, "has_audio": a is not None,
            "width": int(v["width"]) if v else None, "height": int(v["height"]) if v else None}


def prepare(src: Path, job_dir: Path, kind: str) -> dict:
    """Normalise the upload into what the model and the player need."""
    info = probe(src) if kind != "image" else {"duration": IMAGE_SECONDS, "has_audio": False}
    if kind != "image" and info["duration"] <= 0:
        raise ValueError("Could not read the duration of this file.")
    if info["duration"] > MAX_SECONDS:
        raise ValueError(f"File is {info['duration'] / 60:.0f} min; the limit is {MAX_SECONDS // 60} min.")

    scale = "scale='min(854,iw)':-2:flags=bicubic,scale=trunc(iw/2)*2:trunc(ih/2)*2"
    enc = ["-c:v", "libx264", "-preset", "veryfast", "-crf", "24", "-pix_fmt", "yuv420p",
           "-c:a", "aac", "-b:a", "128k", "-ar", "44100", "-movflags", "+faststart"]
    if kind == "image":
        media = job_dir / "media.mp4"
        _run(["ffmpeg", "-y", "-loop", "1", "-i", str(src), "-f", "lavfi", "-i",
              "anullsrc=r=44100:cl=stereo", "-t", str(IMAGE_SECONDS), "-r", "25",
              "-vf", scale, "-shortest", *enc, str(media)])
        _run(["ffmpeg", "-y", "-i", str(src), "-vf", "scale='min(960,iw)':-2", "-frames:v", "1",
              str(job_dir / "poster.jpg")])
    elif kind == "video":
        media = job_dir / "media.mp4"
        cmd = ["ffmpeg", "-y", "-i", str(src)]
        if not info["has_audio"]:
            cmd += ["-f", "lavfi", "-i", "anullsrc=r=44100:cl=stereo", "-shortest"]
        _run([*cmd, "-vf", scale, "-r", "25", *enc, str(media)])
        _run(["ffmpeg", "-y", "-ss", str(min(1.0, info["duration"] / 2)), "-i", str(media),
              "-frames:v", "1", "-vf", "scale='min(960,iw)':-2", str(job_dir / "poster.jpg")])
    else:
        media = job_dir / "media.mp3"
        _run(["ffmpeg", "-y", "-i", str(src), "-vn", "-ar", "44100", "-b:a", "128k", str(media)])

    model_input = media
    if kind in ("video", "image"):
        # The video encoder resizes to a 292 px short side; doing it once here makes decoding cheap.
        model_input = job_dir / "model.mp4"
        _run(["ffmpeg", "-y", "-i", str(media), "-vf",
              "scale='if(gt(iw,ih),-2,292)':'if(gt(iw,ih),292,-2)':flags=bicubic",
              "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-g", "8", "-pix_fmt", "yuv420p",
              "-c:a", "copy", str(model_input)])
        thumbs = job_dir / "thumbs"
        thumbs.mkdir(exist_ok=True)
        _run(["ffmpeg", "-y", "-i", str(media), "-vf", "fps=1,scale=320:-2", "-q:v", "5",
              str(thumbs / "%05d.jpg")])
    final = probe(media)
    return {"media": media.name, "model_input": model_input.name, "duration": final["duration"], "has_audio": info["has_audio"],
            "width": final.get("width"), "height": final.get("height")}


def build_events(event: dict, with_words: bool):
    """Events table for one file: audio track, word timings, then 30-60 s chunks.

    Same steps as tribev2.demo_utils.get_audio_and_text_events, except that speech is
    transcribed *before* the audio is chunked. In the stock order the whole-file
    transcript is attached once per chunk with shifted times, which duplicates every
    word for inputs longer than a minute.
    """
    import pandas as pd
    from neuralset.events.transforms import (AddContextToWords, AddSentenceToWords, AddText, ChunkEvents,
                                             ExtractAudioFromVideo, RemoveMissing)
    from neuralset.events.utils import standardize_events
    from tribev2.eventstransforms import ExtractWordsFromAudio

    ev = ExtractAudioFromVideo()(standardize_events(pd.DataFrame([event])))
    if with_words:
        ev = ExtractWordsFromAudio()(ev)
    ev = ChunkEvents(event_type_to_chunk="Audio", max_duration=60, min_duration=30)(ev)
    ev = ChunkEvents(event_type_to_chunk="Video", max_duration=60, min_duration=30)(ev)
    if with_words and "Word" in set(ev.type.unique()):
        for transform in (AddText(), AddSentenceToWords(max_unmatched_ratio=0.05),
                          AddContextToWords(sentence_only=False, max_context_len=1024, split_field=""),
                          RemoveMissing()):
            ev = transform(ev)
    return standardize_events(ev)


class Engine:
    """Holds the TRIBE v2 model in memory and runs one job at a time."""

    def __init__(self, cache_dir: Path):
        self.cache_dir = cache_dir
        self.model = None
        self.lock = threading.Lock()
        self.load_seconds = None
        self.error = None

    def load(self):
        if self.model is not None:
            return
        t0 = time.time()
        from tribev2.demo_utils import TribeModel

        import fast
        fast.apply()
        self.cache_dir.mkdir(parents=True, exist_ok=True)
        self.model = TribeModel.from_pretrained(
            "facebook/tribev2", cache_folder=str(self.cache_dir),
            config_update={"data.text_feature.model_name": TEXT_MODEL},
        )
        self.load_seconds = round(time.time() - t0, 1)
        log.info("TRIBE v2 loaded in %.1fs", self.load_seconds)

    def predict(self, media: Path, kind: str, has_audio: bool, on_stage=lambda s: None, stride: int = 1):
        """Returns (preds[T, 20484], times[T], words)."""
        import pandas as pd
        import torch

        with self.lock:
            self.load()
            want_text = kind != "image" and has_audio
            event = {"type": "Audio" if kind == "audio" else "Video", "filepath": str(media),
                     "start": 0, "timeline": "default", "subject": "default"}
            on_stage("transcribing" if want_text else "reading")
            events = None
            if want_text:
                try:
                    events = build_events(event, with_words=True)
                except Exception as e:  # no speech, or the aligner found nothing
                    log.warning("Transcript step failed (%s); continuing without words", str(e)[:300])
            if events is None:
                events = build_events(event, with_words=False)

            words = []
            if "Word" in set(events.type.unique()):
                w = events[events.type == "Word"]
                words = [{"text": str(r.text), "start": round(float(r.start), 2),
                          "end": round(float(r.start + r.duration), 2)} for r in w.itertuples()]

            on_stage("predicting")
            import fast
            fast.VideoModel.begin_job(stride)
            preds, segments = self.model.predict(events=events, verbose=False)
            times = np.array([float(getattr(s, "start", i)) for i, s in enumerate(segments)])
            order = np.argsort(times, kind="stable")
            preds, times = preds[order], times[order]
            if torch.cuda.is_available():
                torch.cuda.empty_cache()
            return preds.astype(np.float32), times, words

    def clear_cache(self):
        """Extracted features are keyed by job path and never reused; call at startup only."""
        shutil.rmtree(self.cache_dir, ignore_errors=True)


def write_result(job_dir: Path, preds: np.ndarray, times: np.ndarray, kind: str, extra: dict) -> dict:
    """Analyse predictions and write result.json, frames.bin and systems.npy."""
    result = analysis.analyze(preds, times, extra.get("words"), kind)
    frames, vmax = analysis.cell_frames(preds)
    (job_dir / "frames.bin").write_bytes(frames.tobytes())
    np.save(job_dir / "systems.npy", analysis.system_series(preds))
    result.update(extra)
    result["frames"] = {"n": int(frames.shape[0]), "cells": int(frames.shape[1]), "vmax": round(vmax, 4)}
    tmp = job_dir / "result.json.tmp"
    tmp.write_text(json.dumps(result, separators=(",", ":")))
    tmp.replace(job_dir / "result.json")
    return result


def reanalyze(job_dir: Path) -> dict | None:
    """Recompute a finished scan's analysis from its stored predictions (after norms or weights change)."""
    if not (job_dir / "preds.npy").exists() or not (job_dir / "result.json").exists():
        return None
    old = json.loads((job_dir / "result.json").read_text())
    keep = ("media", "duration", "width", "height", "words", "has_thumbs", "model", "compute_seconds")
    preds = np.load(job_dir / "preds.npy").astype(np.float32)
    return write_result(job_dir, preds, np.load(job_dir / "times.npy"), old["kind"], {k: old[k] for k in keep if k in old})


def estimate_seconds(kind: str, seconds: float, stride: int) -> int:
    """Rough run time on a 48 GB A40: fixed model start-up plus one encoder pass per stride."""
    if kind == "image":
        return 50
    if kind == "audio":
        return int(60 + 0.25 * seconds)
    return int(75 + 1.1 * (seconds * 2 / stride) + 0.6 * seconds)  # last term: transcript + word features


def run_job(engine: Engine, job_dir: Path, src: Path, kind: str, on_stage=lambda s: None,
            on_info=lambda d: None) -> dict:
    t0 = time.time()
    on_stage("preparing")
    info = prepare(src, job_dir, kind)
    stride = stride_for(kind, info["duration"])
    on_info({"media_seconds": round(info["duration"], 1),
             "eta_seconds": estimate_seconds(kind, info["duration"], stride)})
    preds, times, words = engine.predict(job_dir / info["model_input"], kind, info["has_audio"], on_stage, stride)
    import fast
    encoder_passes = fast.VideoModel.computed
    on_stage("analysing")
    np.save(job_dir / "preds.npy", preds.astype(np.float16))
    np.save(job_dir / "times.npy", times)
    extra = {
        "media": info["media"], "duration": round(info["duration"], 2),
        "width": info.get("width"), "height": info.get("height"),
        "words": words, "has_thumbs": kind in ("video", "image"),
        "model": {"name": "facebook/tribev2", "text_encoder": TEXT_MODEL, "space": "fsaverage5",
                  "vertices": int(preds.shape[1]), "video_stride": min(stride, 99),
                  "video_encoder_passes": encoder_passes, "precision": "fp16 video encoder"},
        "compute_seconds": round(time.time() - t0, 1),
    }
    result = write_result(job_dir, preds, times, kind, extra)
    for tmp in ("model.mp4", "media.wav", "model.wav"):
        (job_dir / tmp).unlink(missing_ok=True)
    return result
