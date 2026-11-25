"""Inference-speed patches for the feature extractors.

The video encoder (V-JEPA 2 ViT-g, 64 frames per clip) dominates run time, so:

- it is kept in memory between jobs and run under half-precision autocast
  (correlation with full precision > 0.9999 on our test clip);
- for longer videos it is evaluated every `stride`-th half-second step and the
  last features are held in between. TRIBE v2 was trained with a clip every
  half second, so stride > 1 is an approximation; `pipeline.stride_for` picks
  it from the duration and the result records which stride was used.
"""
from __future__ import annotations

import logging

import torch

log = logging.getLogger("josef.fast")
VideoModel = None  # set by apply()
_TEXT_PATCHED = False


class _StayOnGpu(torch.Tensor):
    """Per-layer hidden states that ignore .cpu(), so token selection and pooling
    happen on the GPU and only the pooled word vector is copied to host memory."""

    def cpu(self, *args, **kwargs):  # type: ignore[override]
        if self.ndim == 3:           # (batch, tokens, dim): one layer's states
            return self
        return torch.Tensor.cpu(self.as_subclass(torch.Tensor), *args, **kwargs)


def _patch_text() -> None:
    """Language model in half precision, without copying every layer of every token to the CPU.

    The stock extractor moves all hidden states (about 2 GB per batch) to host
    memory before selecting the target word; that copy dominated run time for
    dialogue-heavy videos.
    """
    from neuralset.extractors import text as nst

    cls = nst.HuggingFaceText
    global _TEXT_PATCHED
    if _TEXT_PATCHED or not torch.cuda.is_available():
        return
    original = cls._load_model

    def _load_model(self, **kwargs):
        kwargs.setdefault("torch_dtype", torch.float16)
        model = original(self, **kwargs)
        forward = model.forward

        def fast_forward(*a, **k):
            out = forward(*a, **k)
            states = getattr(out, "hidden_states", None)
            if states is not None:
                out.hidden_states = tuple(h.float().as_subclass(_StayOnGpu) for h in states)
            return out

        model.forward = fast_forward
        return model

    cls._load_model = _load_model
    _TEXT_PATCHED = True
    log.info("text encoder: fp16, pooled on GPU")


def apply() -> None:
    from neuralset.extractors import video as nsv

    Base = nsv._HFVideoModel
    if getattr(Base, "_josef", False):
        return

    class FastVideoModel(Base):  # type: ignore[misc, valid-type]
        _josef = True
        _cache: dict = {}
        stride = 1      # set per job by the pipeline
        calls = 0       # half-second steps seen in the current job
        computed = 0
        _held = None

        def __new__(cls, *args, **kwargs):
            key = repr((args, sorted(kwargs.items())))
            if key not in cls._cache:
                cls._cache[key] = super().__new__(cls)
            return cls._cache[key]

        def __init__(self, *args, **kwargs):
            if getattr(self, "_ready", False):
                return
            super().__init__(*args, **kwargs)
            self._ready = True

        def predict(self, images, audio=None):
            if torch.cuda.is_available():
                with torch.autocast("cuda", dtype=torch.float16):
                    return super().predict(images, audio)
            return super().predict(images, audio)

        def predict_hidden_states(self, images, audio=None):
            cls = type(self)
            k = cls.calls
            cls.calls += 1
            # compute on the last step of each group so held features never lead the video
            if cls._held is not None and cls.stride > 1 and (k + 1) % cls.stride != 0:
                return cls._held
            out = super().predict_hidden_states(images, audio).float()
            cls.computed += 1
            cls._held = out if cls.stride > 1 else None
            return out

        @classmethod
        def begin_job(cls, stride: int) -> None:
            cls.stride, cls.calls, cls.computed, cls._held = max(1, int(stride)), 0, 0, None

    _patch_text()
    nsv._HFVideoModel = FastVideoModel
    global VideoModel
    VideoModel = FastVideoModel
    log.info("video encoder: cached, fp16 autocast")
