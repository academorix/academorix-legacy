"""Detection stage: run the configured ``Detector`` over every sampled frame."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Iterable, Sequence

from ..detectors.base import Detection, Detector, Frame


@dataclass(frozen=True)
class FrameDetections:
    """One frame and what the detector found in it."""

    frame: Frame
    detections: Sequence[Detection]


def detect_all(detector: Detector, frames: Iterable[Frame]) -> list[FrameDetections]:
    """Run the detector on every frame, keeping detections scored 0.3 or more."""
    out: list[FrameDetections] = []
    for f in frames:
        dets = [d for d in detector.detect(f) if d.score >= 0.3]
        out.append(FrameDetections(frame=f, detections=dets))
    return out
