"""Frames stage: sample frames for analysis (5-10 fps, ADR 0041).

The real source decodes the raw video with ffmpeg (an LGPL build) into a temporary directory that
is deleted when the job ends; frames are never stored, uploaded or kept. Until the video DPIA is
signed only the fake source exists: it yields frame indexes and times with no pixels at all.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Iterator

from ..detectors.base import Frame


class NotConfigured(RuntimeError):
    """A real provider was asked for before the video DPIA / detector licence sign-off."""


@dataclass(frozen=True)
class FrameSpec:
    duration_s: int
    analysis_fps: float
    width: int
    height: int


def fake_frames(spec: FrameSpec) -> Iterator[Frame]:
    """Frame times at the analysis rate over the whole video; no pixels."""
    total = int(spec.duration_s * spec.analysis_fps)
    step_ms = 1000.0 / spec.analysis_fps
    for i in range(total):
        yield Frame(index=i, t_ms=int(round(i * step_ms)), width=spec.width, height=spec.height)


def video_frames(spec: FrameSpec, source: str) -> Iterator[Frame]:
    """The frame source named by the job spec; only ``fake`` is configured."""
    if source != "fake":
        raise NotConfigured("real video decoding is not configured until the video DPIA is signed")
    return fake_frames(spec)
