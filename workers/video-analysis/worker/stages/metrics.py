"""Metrics stage: per-player numbers from a track's path and its events.

Each number carries a confidence from how much of the video the track covers (a player hidden
behind others half the time gets half the confidence). The backend never sends a number below
``FAMILY_CONFIDENCE`` (0.7) to development or a family; the coach sees all of them, labelled.
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np

from .events import SPRINT_MPS, EventOut, PlayerPath, speeds

MAX_STEP_MPS = 12.0


@dataclass(frozen=True)
class MetricOut:
    track_id: str
    metric: str
    value: float
    confidence: float


def player_metrics(
    path: PlayerPath,
    events: list[EventOut],
    fps: float,
    high_speed_mps: float = SPRINT_MPS,
) -> list[MetricOut]:
    dist = 0.0
    hsd = 0.0
    for i in range(1, len(path.frames)):
        dt = (path.frames[i] - path.frames[i - 1]) / fps
        if dt <= 0:
            continue
        step = float(np.linalg.norm(path.xy[i] - path.xy[i - 1]))
        if step / dt > MAX_STEP_MPS:
            continue  # a tracking jump, not running
        dist += step
        if step / dt >= high_speed_mps:
            hsd += step
    v = speeds(path, fps)
    top = float(v.max()) if len(v) else 0.0
    mine = [e for e in events if e.track_id == path.track_id]
    conf = round(0.92 * path.coverage, 2)
    return [
        MetricOut(path.track_id, "distance_m", round(dist, 1), conf),
        MetricOut(path.track_id, "high_speed_distance_m", round(hsd, 1), conf),
        MetricOut(path.track_id, "top_speed_mps", round(top, 2), round(conf * 0.95, 2)),
        MetricOut(path.track_id, "sprints", float(sum(1 for e in mine if e.kind == "sprint")), conf),
        MetricOut(path.track_id, "passes", float(sum(1 for e in mine if e.kind == "pass")), round(conf * 0.9, 2)),
        MetricOut(path.track_id, "shots", float(sum(1 for e in mine if e.kind == "shot")), round(conf * 0.9, 2)),
    ]
