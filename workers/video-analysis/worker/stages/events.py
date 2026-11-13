"""Events stage: sprints, passes, possession changes and shots from tracks and the ball.

Rules first (ADR 0041); learned models come later, each with its own eval. Every event carries a
confidence; the backend shows it to the coach and keeps low-confidence numbers from families.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Optional

import numpy as np

SPRINT_MPS = 5.5
SPRINT_MIN_S = 1.0
OWNER_RADIUS_M = 2.0
GOAL_HALF_WIDTH_M = 3.0
GOAL_DEPTH_M = 1.0
# Faster than any person runs (the fastest recorded sprint peaks near 12.4 m/s, over 100 m): a step
# or a one-second speed above this is a tracking jump (an identity swap, a camera pan against a
# fixed calibration), never running. Distance, top speed and sprints all leave it out.
MAX_STEP_MPS = 12.0


@dataclass(frozen=True)
class PlayerPath:
    track_id: str
    team_side: str
    frames: np.ndarray  # frame indexes, ascending
    xy: np.ndarray  # Nx2 metres
    coverage: float  # share of the video's frames the track was seen in


@dataclass(frozen=True)
class BallPath:
    frames: np.ndarray
    xy: np.ndarray


@dataclass(frozen=True)
class EventOut:
    kind: str
    t_ms: int
    track_id: Optional[str]
    x_m: float
    y_m: float
    confidence: float


def speeds(path: PlayerPath, fps: float) -> np.ndarray:
    """Speed per observation (m/s) over a one-second window; gaps and jumps don't make speed.

    A window faster than ``MAX_STEP_MPS`` is a tracking jump and reads 0, so it can't become a top
    speed or start a sprint.
    """
    n = len(path.frames)
    out = np.zeros(n)
    win = max(1, int(round(fps)))
    for i in range(n):
        j = i - win
        if j < 0:
            continue
        dt = (path.frames[i] - path.frames[j]) / fps
        if dt <= 0 or dt > 1.5 * win / fps:
            continue
        v = float(np.linalg.norm(path.xy[i] - path.xy[j]) / dt)
        out[i] = v if v <= MAX_STEP_MPS else 0.0
    return out


def sprint_events(
    path: PlayerPath,
    fps: float,
    sprint_mps: float = SPRINT_MPS,
    sprint_min_s: float = SPRINT_MIN_S,
) -> list[EventOut]:
    """Runs at or above ``sprint_mps`` for at least ``sprint_min_s`` (the sport's thresholds)."""
    v = speeds(path, fps)
    out: list[EventOut] = []
    start: Optional[int] = None
    for i in range(len(v) + 1):
        fast = i < len(v) and v[i] >= sprint_mps
        if fast and start is None:
            start = i
        if not fast and start is not None:
            dur = (path.frames[i - 1] - path.frames[start]) / fps
            if dur >= sprint_min_s:
                out.append(
                    EventOut(
                        "sprint",
                        int(round(path.frames[start] * 1000 / fps)),
                        path.track_id,
                        round(float(path.xy[start, 0]), 2),
                        round(float(path.xy[start, 1]), 2),
                        round(0.85 * path.coverage, 2),
                    )
                )
            start = None
    return out


def ball_events(
    players: list[PlayerPath],
    ball: BallPath,
    fps: float,
    length_m: float,
    width_m: float,
    owner_radius_m: float = OWNER_RADIUS_M,
) -> list[EventOut]:
    """Possession, passes and shots from who is nearest the ball, frame by frame."""
    where: dict[str, dict[int, np.ndarray]] = {
        p.track_id: {int(f): p.xy[i] for i, f in enumerate(p.frames)} for p in players
    }
    side = {p.track_id: p.team_side for p in players}
    cov = {p.track_id: p.coverage for p in players}
    out: list[EventOut] = []
    owner: Optional[str] = None
    in_goal = False
    for i, f in enumerate(ball.frames):
        f = int(f)
        b = ball.xy[i]
        t_ms = int(round(f * 1000 / fps))
        mouth = (b[0] <= GOAL_DEPTH_M or b[0] >= length_m - GOAL_DEPTH_M) and abs(
            b[1] - width_m / 2.0
        ) <= GOAL_HALF_WIDTH_M
        if mouth and not in_goal and owner is not None:
            out.append(EventOut("shot", t_ms, owner, round(float(b[0]), 2), round(float(b[1]), 2), round(0.8 * cov[owner], 2)))
        in_goal = mouth
        if mouth:
            continue
        best: Optional[str] = None
        best_d = owner_radius_m
        for tid in sorted(where):
            pos = where[tid].get(f)
            if pos is None:
                continue
            d = float(np.linalg.norm(pos - b))
            if d < best_d:
                best, best_d = tid, d
        if best is None or best == owner:
            continue
        if owner is not None and side[owner] == side[best] and side[best] != "unknown":
            out.append(EventOut("pass", t_ms, owner, round(float(b[0]), 2), round(float(b[1]), 2), round(0.75 * cov[owner], 2)))
        elif owner is None or side[owner] != side[best]:
            out.append(EventOut("possession", t_ms, best, round(float(b[0]), 2), round(float(b[1]), 2), round(0.75 * cov[best], 2)))
        owner = best
    return out
