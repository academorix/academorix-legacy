"""Player stats from tracks (``video.analysis.playerStats``): minutes on the pitch, involvements,
heat map grid, and the smoothing the real detector's paths need before speeds mean anything.

Positions only: every number here comes from a track's pitch coordinates (metres) and the ball's.
No image, crop or appearance feature reaches this stage.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Optional

import numpy as np

from .events import BallPath, PlayerPath

# A gap up to this long inside a track still counts as time on the pitch (the player was hidden
# behind another or the camera panned away for a moment).
MINUTES_GAP_S = 3.0


@dataclass(frozen=True)
class Heatmap:
    """One track's heatmap: grid size and the count per cell."""

    track_id: str
    cols: int
    rows: int
    cells: list[int]


def smooth_path(path: PlayerPath, fps: float, window_s: float = 1.0) -> PlayerPath:
    """Centred moving average over ``window_s`` within each run of consecutive frames.

    A detector's box jitters a few pixels per frame; on a wide shot that is tens of centimetres,
    which turns into phantom distance and speed. Runs are split at gaps so a hidden spell is never
    averaged across.
    """
    n = len(path.frames)
    if n < 3:
        return path
    half = max(1, int(round(window_s * fps / 2)))
    out = path.xy.astype(float).copy()
    breaks = np.where(np.diff(path.frames) > 1)[0] + 1
    for run in np.split(np.arange(n), breaks):
        if len(run) < 3:
            continue
        xy = path.xy[run].astype(float)
        cs = np.vstack([np.zeros((1, 2)), np.cumsum(xy, axis=0)])
        for k in range(len(run)):
            lo = max(0, k - half)
            hi = min(len(run), k + half + 1)
            out[run[k]] = (cs[hi] - cs[lo]) / (hi - lo)
    return PlayerPath(path.track_id, path.team_side, path.frames, out, path.coverage)


def minutes_on_pitch(path: PlayerPath, fps: float, gap_s: float = MINUTES_GAP_S) -> float:
    """Seen time plus short gaps (up to ``gap_s``), in minutes."""
    if len(path.frames) == 0:
        return 0.0
    gap_frames = gap_s * fps
    total_frames = 1.0
    for d in np.diff(path.frames):
        total_frames += float(d) if d <= gap_frames else 1.0
    return total_frames / fps / 60.0


def involvements(
    players: list[PlayerPath],
    ball: BallPath,
    radius_m: float,
) -> dict[str, int]:
    """How often each track became the player nearest the ball (within ``radius_m``).

    One involvement per spell: the count goes up when the nearest player changes to this track,
    not on every frame it stays nearest.
    """
    where: dict[str, dict[int, np.ndarray]] = {
        p.track_id: {int(f): p.xy[i] for i, f in enumerate(p.frames)} for p in players
    }
    counts = {p.track_id: 0 for p in players}
    owner: Optional[str] = None
    for i, f in enumerate(ball.frames):
        b = ball.xy[i]
        best: Optional[str] = None
        best_d = radius_m
        for tid in sorted(where):
            pos = where[tid].get(int(f))
            if pos is None:
                continue
            d = float(np.linalg.norm(pos - b))
            if d <= best_d:
                best, best_d = tid, d
        if best is not None and best != owner:
            counts[best] += 1
        if best is not None:
            owner = best
    return counts


def heatmap(path: PlayerPath, length_m: float, width_m: float, cols: int, rows: int) -> Heatmap:
    """Per-mille share of the track's observations in each cell (row-major, x along the length).

    Rounded so the cells sum to 1000 (largest remainders get the rounding), off-pitch positions
    clamped to the edge cells.
    """
    cells = np.zeros(cols * rows, dtype=float)
    if len(path.frames):
        cx = np.clip((path.xy[:, 0] / length_m * cols).astype(int), 0, cols - 1)
        cy = np.clip((path.xy[:, 1] / width_m * rows).astype(int), 0, rows - 1)
        np.add.at(cells, cy * cols + cx, 1.0)
        cells = cells / cells.sum() * 1000.0
    floor = np.floor(cells).astype(int)
    short = 1000 - int(floor.sum()) if len(path.frames) else 0
    if short > 0:
        order = np.argsort(-(cells - floor), kind="stable")[:short]
        floor[order] += 1
    return Heatmap(path.track_id, cols, rows, [int(c) for c in floor])
