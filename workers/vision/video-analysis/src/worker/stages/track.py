"""Tracking stage: give each person a track id across frames.

Production uses ByteTrack from the Apache-2.0 Roboflow ``trackers`` package (never BoxMOT,
AGPL-3.0). This skeleton ships a small greedy tracker: detections are matched to live tracks by
foot-point distance, gated by how far a person can run in the gap, and only within the same kit
colour. A track that is not seen for ``max_gap_frames`` ends. Tracks are joined by position,
motion and kit colour only; never by appearance features or faces.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Optional

import numpy as np

from ..detectors.base import Detection, Frame
from .detect import FrameDetections

MAX_SPEED_MPS = 10.0


@dataclass
class Observation:
    """One detection of a track in one frame."""

    frame: Frame
    detection: Detection


@dataclass
class RawTrack:
    """One tracker track (before identity): its class, kit colour and observations."""

    key: int
    cls: str
    kit_rgb: Optional[tuple[int, int, int]]
    observations: list[Observation] = field(default_factory=list)

    @property
    def last(self) -> Observation:
        """The track's latest observation."""
        return self.observations[-1]


@dataclass
class TrackingResult:
    """The tracker's output: people tracks, ball observations and the frame count."""

    people: list[RawTrack]
    ball: list[Observation]
    total_frames: int


def track_all(
    per_frame: list[FrameDetections],
    px_per_m: float,
    fps: float,
    max_gap_frames: int = 20,
) -> TrackingResult:
    """Link detections frame to frame into tracks (gaps up to ``max_gap_frames``)."""
    live: list[RawTrack] = []
    done: list[RawTrack] = []
    ball: list[Observation] = []
    next_key = 0
    for fd in per_frame:
        f = fd.frame
        people = [d for d in fd.detections if d.cls != "ball"]
        for d in fd.detections:
            if d.cls == "ball":
                ball.append(Observation(f, d))
        # End tracks that have been lost for too long.
        still: list[RawTrack] = []
        for t in live:
            (done if f.index - t.last.frame.index > max_gap_frames else still).append(t)
        live = still
        pairs: list[tuple[float, int, int]] = []
        for ti, t in enumerate(live):
            gap_s = max(1, f.index - t.last.frame.index) / fps
            gate = max(1.5, MAX_SPEED_MPS * gap_s) * px_per_m
            tp = np.array(t.last.detection.foot_point)
            for di, d in enumerate(people):
                if d.kit_rgb != t.kit_rgb:
                    continue
                dist = float(np.linalg.norm(np.array(d.foot_point) - tp))
                if dist <= gate:
                    pairs.append((dist, ti, di))
        pairs.sort()
        used_t: set[int] = set()
        used_d: set[int] = set()
        for _dist, ti, di in pairs:
            if ti in used_t or di in used_d:
                continue
            used_t.add(ti)
            used_d.add(di)
            live[ti].observations.append(Observation(f, people[di]))
        for di, d in enumerate(people):
            if di in used_d:
                continue
            live.append(RawTrack(key=next_key, cls=d.cls, kit_rgb=d.kit_rgb, observations=[Observation(f, d)]))
            next_key += 1
    done.extend(live)
    done.sort(key=lambda t: t.key)
    return TrackingResult(people=done, ball=ball, total_frames=len(per_frame))
