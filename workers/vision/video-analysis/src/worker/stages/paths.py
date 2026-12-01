"""Sampled pitch positions per track and for the ball (``video.studioMoment``).

The backend places every tracked player and the ball on a Coach Studio board at a moment the
coach picks. For that it needs where each one was over time: one position every ``step_ms`` from
the start of the video, the observation nearest each sample time within half a step, or null
while the track (or ball) was not seen. Positions in metres only, never an image.

The job spec asks for paths (``paths.stepMs``) only while the academy's flag is on; without it the
result carries none.
"""

from __future__ import annotations

from typing import Optional

import numpy as np

# Bounds the shared schema holds (packages/academorix/domain/src/core/video/result-schema.ts).
MIN_STEP_MS = 500
MAX_STEP_MS = 60_000
BALL = "ball"


def _clip(v: float) -> float:
    return round(float(min(max(v, -10.0), 200.0)), 1)


def sample_path(
    frames: np.ndarray,
    xy: np.ndarray,
    fps: float,
    step_ms: int,
    duration_s: float,
) -> list[Optional[float]]:
    """Flat ``[x0, y0, x1, y1, ...]`` every ``step_ms`` from 0 to the end of the video.

    Each sample is the observation nearest its time within half a step (0.1 m), else a null pair.
    """
    if not MIN_STEP_MS <= step_ms <= MAX_STEP_MS:
        raise ValueError(f"step_ms must be {MIN_STEP_MS}..{MAX_STEP_MS}")
    n = int((duration_s * 1000) // step_ms) + 1
    out: list[Optional[float]] = []
    t_obs = np.asarray(frames, dtype=float) / float(fps) * 1000.0
    half = step_ms / 2.0
    for k in range(n):
        t = k * step_ms
        best: Optional[int] = None
        if len(t_obs):
            i = int(np.searchsorted(t_obs, t))
            for j in (i - 1, i):
                if 0 <= j < len(t_obs) and abs(t_obs[j] - t) <= half:
                    if best is None or abs(t_obs[j] - t) < abs(t_obs[best] - t):
                        best = j
        if best is None:
            out.extend([None, None])
        else:
            out.extend([_clip(xy[best, 0]), _clip(xy[best, 1])])
    return out


def result_paths(
    tracks: list[tuple[str, np.ndarray, np.ndarray]],
    ball_frames: np.ndarray,
    ball_xy: np.ndarray,
    fps: float,
    step_ms: int,
    duration_s: float,
) -> list[dict]:
    """The result's ``paths``: one per track (``(track id, frames, xy)``) and one for the ball."""
    out = [
        {"trackId": tid, "stepMs": step_ms, "xy": sample_path(f, xy, fps, step_ms, duration_s)}
        for tid, f, xy in tracks
    ]
    out.append(
        {
            "trackId": BALL,
            "stepMs": step_ms,
            "xy": sample_path(ball_frames, ball_xy, fps, step_ms, duration_s),
        }
    )
    return out
