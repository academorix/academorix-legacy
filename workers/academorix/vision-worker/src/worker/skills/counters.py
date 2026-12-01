"""Count or time a skills challenge from body keypoints and the ball (pure; no frames, no model).

Each counter reads a ``KeypointClip`` (one player's COCO-17 keypoints per frame, the ball's centre
and radius, image pixels with y pointing down) and returns a ``SkillResultV1``. Distances are
measured in body heights (nose to ankles), so the same rules hold for a child or an adult, near
the camera or far from it.

- ``keepups``: a touch is the ball's lowest point in the air near a foot, knee, chest or head; a
  drop is the ball reaching the ground. The result is the longest run of touches between drops.
- ``bounces``: a bounce is the ball's lowest point at the floor, counted inside the window.
- ``wall_passes``: a pass is the ball's turn at the far side (the wall) followed by its return to
  the player, counted inside the window from the first pass.
- ``course_time``: the time from the hips crossing the start line to crossing the finish line,
  with the ball kept near the feet (the cone dribble).

A result the counter is unsure about carries a flag (``ball_lost``, ``no_person``,
``several_people``, ``too_long``, ``not_finished``) and a lower confidence, and the backend sends it
to the coach instead of counting it at once.
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from statistics import median
from typing import Callable, Optional

from .schema import (
    MAX_CLIP_SECONDS,
    ChallengeSpec,
    Frame,
    KeypointClip,
    SkillEvent,
    SkillResultV1,
)

# Keypoints that may touch the ball in keep-ups (feet, knees, chest, head).
TOUCH_PARTS = (
    "left_ankle",
    "right_ankle",
    "left_knee",
    "right_knee",
    "left_shoulder",
    "right_shoulder",
    "nose",
)
ANKLES = ("left_ankle", "right_ankle")
HIPS = ("left_hip", "right_hip")

MIN_KEYPOINT_SCORE = 0.3
TOUCH_REACH = 0.45  # body heights from a touching part to the ball's edge
TURN_EPS = 0.02  # body heights the ball must move for a turn to count (noise floor)
BOUNCE_FLOOR = 0.08  # body heights above the ground a bounce's lowest point may be
WALL_MIN = 1.0  # body heights from the player the ball must travel to reach the wall
RETURN_MAX = 0.6  # body heights from the player a returning ball must come back to
DRIBBLE_REACH = 0.7  # body heights from the nearer ankle the ball stays while dribbling
LOST_RATIO = 0.3  # share of frames without the ball (or far from it) that raises ball_lost
NO_PERSON_RATIO = 0.5
OTHERS_RATIO = 0.2


@dataclass(frozen=True)
class _Ctx:
    frames: list[Frame]
    height: float  # body height in pixels
    ground: float  # ground line (y, pixels)
    flags: list[str]
    duration_s: float


def _kp(f: Frame, name: str) -> Optional[tuple[float, float, float]]:
    if f.pose is None:
        return None
    p = f.pose.get(name)
    return p if p is not None and p[2] >= MIN_KEYPOINT_SCORE else None


def _mean_point(f: Frame, names: tuple[str, ...]) -> Optional[tuple[float, float, float]]:
    pts = [p for p in (_kp(f, n) for n in names) if p is not None]
    if not pts:
        return None
    return (
        sum(p[0] for p in pts) / len(pts),
        sum(p[1] for p in pts) / len(pts),
        sum(p[2] for p in pts) / len(pts),
    )


def _context(clip: KeypointClip) -> Optional[_Ctx]:
    flags: list[str] = []
    frames = list(clip.frames)
    if frames and frames[-1].t_ms > MAX_CLIP_SECONDS * 1000:
        flags.append("too_long")
        frames = [f for f in frames if f.t_ms <= MAX_CLIP_SECONDS * 1000]
    if not frames:
        return None
    with_pose = [f for f in frames if f.pose]
    if len(with_pose) < len(frames) * (1 - NO_PERSON_RATIO):
        flags.append("no_person")
    if sum(1 for f in frames if f.others > 0) > len(frames) * OTHERS_RATIO:
        flags.append("several_people")
    heights, ankles = [], []
    for f in with_pose:
        nose, ank = _kp(f, "nose"), [p for p in (_kp(f, a) for a in ANKLES) if p]
        if nose and ank:
            low = max(p[1] for p in ank)
            heights.append(low - nose[1])
            ankles.append(low)
    if not heights or median(heights) <= 0:
        if "no_person" not in flags:
            flags.append("no_person")
        return _Ctx(frames, 0.0, 0.0, flags, frames[-1].t_ms / 1000)
    h = median(heights)
    return _Ctx(frames, h, median(ankles) + 0.03 * h, flags, frames[-1].t_ms / 1000)


def _ball_series(ctx: _Ctx) -> list[tuple[int, Frame]]:
    return [(i, f) for i, f in enumerate(ctx.frames) if f.ball is not None]


def _turns(
    series: list[tuple[int, Frame]], value: Callable[[Frame], float], eps: float
) -> list[int]:
    """Indexes (into ``series``) where ``value`` peaks: it rose by more than ``eps`` before the
    point and falls by more than ``eps`` after it (looking up to three samples each way)."""
    out: list[int] = []
    vals = [value(f) for _, f in series]
    for k in range(1, len(vals) - 1):
        v = vals[k]
        before = vals[max(0, k - 3) : k]
        after = vals[k + 1 : k + 4]
        if not before or not after:
            continue
        if v < max(before) or v <= max(after):
            continue
        if v - min(before) > eps and v - min(after) > eps:
            out.append(k)
    return out


def _confidence(scores: list[float], missing_ratio: float) -> float:
    if not scores:
        return 0.0
    c = (sum(scores) / len(scores)) * (1 - 0.5 * min(1.0, missing_ratio))
    return round(max(0.0, min(1.0, c)), 3)


def _missing_ratio(ctx: _Ctx, t0: int, t1: int) -> float:
    span = [f for f in ctx.frames if t0 <= f.t_ms <= t1]
    if not span:
        return 1.0
    return sum(1 for f in span if f.ball is None) / len(span)


def _result(
    ctx: _Ctx,
    counter: str,
    value: float,
    unit: str,
    confidence: float,
    events: list[SkillEvent],
    flags: list[str],
    gpu_seconds: int,
) -> SkillResultV1:
    seen: list[str] = []
    for f in [*ctx.flags, *flags]:
        if f not in seen:
            seen.append(f)
    return SkillResultV1(
        counter=counter,
        value=round(value, 2),
        unit=unit,
        confidence=confidence,
        durationS=round(min(ctx.duration_s, MAX_CLIP_SECONDS + 1), 2),
        framesAnalysed=len(ctx.frames),
        events=events,
        flags=seen,
        gpuSeconds=gpu_seconds,
    )


def _empty(clip: KeypointClip, spec: ChallengeSpec, gpu_seconds: int) -> SkillResultV1:
    ctx = _context(clip) or _Ctx([], 0.0, 0.0, ["no_person"], 0.0)
    unit = "s" if spec.counter == "course_time" else "count"
    flags = ["not_finished"] if spec.counter == "course_time" else []
    return _result(ctx, spec.counter, 0, unit, 0.0, [], flags, gpu_seconds)


# --- keep-ups -----------------------------------------------------------------------------------


def count_keepups(ctx: _Ctx, gpu_seconds: int) -> SkillResultV1:
    """Count keep-ups: touches in a row before the ball drops to the ground."""
    h = ctx.height
    series = _ball_series(ctx)
    runs: list[list[tuple[int, float]]] = [[]]  # (t_ms, touch confidence)
    drops: list[int] = []
    turn_set = set(_turns(series, lambda f: f.ball.y, TURN_EPS * h))
    on_ground_prev = False
    for k, (_, f) in enumerate(series):
        b = f.ball
        on_ground = b.y + b.r >= ctx.ground - 0.01 * h
        if on_ground and not on_ground_prev and runs[-1]:
            drops.append(f.t_ms)
            runs.append([])
        on_ground_prev = on_ground
        if k not in turn_set or on_ground:
            continue
        reach = None
        for part in TOUCH_PARTS:
            p = _kp(f, part)
            if p is None:
                continue
            d = math.hypot(p[0] - b.x, p[1] - b.y) - b.r
            if d <= TOUCH_REACH * h and (reach is None or d < reach[0]):
                reach = (d, p[2])
        if reach is not None:
            runs[-1].append((f.t_ms, min(b.score, reach[1])))
    best = max(runs, key=len)
    if not best:
        return _result(ctx, "keepups", 0, "count", 0.0, [], [], gpu_seconds)
    t0, t1 = best[0][0], best[-1][0]
    missing = _missing_ratio(ctx, t0, t1)
    flags = ["ball_lost"] if missing > LOST_RATIO else []
    events = [SkillEvent(kind="touch", tMs=t) for t, _ in best]
    end_drop = next((d for d in drops if d >= t1), None)
    if end_drop is not None:
        events.append(SkillEvent(kind="drop", tMs=end_drop))
    conf = _confidence([c for _, c in best], missing)
    return _result(ctx, "keepups", len(best), "count", conf, events, flags, gpu_seconds)


# --- bounces (dribbles in place) ----------------------------------------------------------------


def count_bounces(ctx: _Ctx, window_s: Optional[float], gpu_seconds: int) -> SkillResultV1:
    """Count the ball's bounces on the ground, within the window when one is set."""
    h = ctx.height
    series = _ball_series(ctx)
    hits: list[tuple[int, float]] = []
    for k in _turns(series, lambda f: f.ball.y, TURN_EPS * h):
        b = series[k][1].ball
        if b.y + b.r >= ctx.ground - BOUNCE_FLOOR * h:
            hits.append((series[k][1].t_ms, b.score))
    if hits and window_s is not None:
        hits = [x for x in hits if x[0] - hits[0][0] <= window_s * 1000]
    if not hits:
        return _result(ctx, "bounces", 0, "count", 0.0, [], [], gpu_seconds)
    missing = _missing_ratio(ctx, hits[0][0], hits[-1][0])
    flags = ["ball_lost"] if missing > LOST_RATIO else []
    events = [SkillEvent(kind="bounce", tMs=t) for t, _ in hits]
    conf = _confidence([c for _, c in hits], missing)
    return _result(ctx, "bounces", len(hits), "count", conf, events, flags, gpu_seconds)


# --- wall passes --------------------------------------------------------------------------------


def count_wall_passes(ctx: _Ctx, window_s: Optional[float], gpu_seconds: int) -> SkillResultV1:
    """Count passes against the wall: the ball going out from the player and back."""
    h = ctx.height
    series = _ball_series(ctx)
    hips = [p for p in (_mean_point(f, HIPS) for f in ctx.frames) if p is not None]
    if not series or not hips:
        return _result(ctx, "wall_passes", 0, "count", 0.0, [], [], gpu_seconds)
    px = median(p[0] for p in hips)
    offsets = sorted(f.ball.x - px for _, f in series)
    far = offsets[-1] if abs(offsets[-1]) >= abs(offsets[0]) else offsets[0]
    side = 1.0 if far >= 0 else -1.0

    def out(f: Frame) -> float:
        return (f.ball.x - px) * side

    walls = [k for k in _turns(series, out, TURN_EPS * h) if out(series[k][1]) >= WALL_MIN * h]
    returns = _turns(series, lambda f: -out(f), TURN_EPS * h)
    passes: list[tuple[int, float]] = []
    for i, k in enumerate(walls):
        nxt = walls[i + 1] if i + 1 < len(walls) else len(series)
        came_back = any(
            k < r < nxt and out(series[r][1]) <= RETURN_MAX * h for r in returns
        ) or any(out(series[j][1]) <= RETURN_MAX * h for j in range(k + 1, nxt))
        if came_back:
            f = series[k][1]
            passes.append((f.t_ms, f.ball.score))
    if passes and window_s is not None:
        passes = [x for x in passes if x[0] - passes[0][0] <= window_s * 1000]
    if not passes:
        return _result(ctx, "wall_passes", 0, "count", 0.0, [], [], gpu_seconds)
    missing = _missing_ratio(ctx, passes[0][0], passes[-1][0])
    flags = ["ball_lost"] if missing > LOST_RATIO else []
    events = [SkillEvent(kind="wall", tMs=t) for t, _ in passes]
    conf = _confidence([c for _, c in passes], missing)
    return _result(ctx, "wall_passes", len(passes), "count", conf, events, flags, gpu_seconds)


# --- course time (cone dribble) ----------------------------------------------------------------


def _crossing(
    pts: list[tuple[int, float]], line: float, forward: bool, after: int
) -> Optional[float]:
    """The first time (ms, interpolated) after ``after`` the hips cross ``line`` going forward."""
    for (t0, x0), (t1, x1) in zip(pts, pts[1:]):
        if t1 <= after:
            continue
        crossed = (x0 < line <= x1) if forward else (x0 > line >= x1)
        if crossed:
            if x1 == x0:
                return float(t1)
            return t0 + (t1 - t0) * (line - x0) / (x1 - x0)
    return None


def time_course(ctx: _Ctx, spec: ChallengeSpec, width: int, gpu_seconds: int) -> SkillResultV1:
    """Time the course from the start line to the finish line (hips' x); flags a run not finished."""
    h = ctx.height
    pts: list[tuple[int, float]] = []
    for f in ctx.frames:
        p = _mean_point(f, HIPS)
        if p is not None:
            pts.append((f.t_ms, p[0] / width))
    if len(pts) < 2:
        return _result(ctx, "course_time", 0, "s", 0.0, [], ["not_finished"], gpu_seconds)
    lo, hi = sorted((spec.start_line, spec.finish_line))
    forward = pts[-1][1] >= pts[0][1]
    start_line, finish_line = (lo, hi) if forward else (hi, lo)
    start = _crossing(pts, start_line, forward, -1)
    finish = _crossing(pts, finish_line, forward, int(start)) if start is not None else None
    if start is None or finish is None:
        events = [SkillEvent(kind="start", tMs=int(start))] if start is not None else []
        return _result(ctx, "course_time", 0, "s", 0.0, events, ["not_finished"], gpu_seconds)
    span = [f for f in ctx.frames if start <= f.t_ms <= finish]
    near, scores = 0, []
    for f in span:
        if f.ball is None:
            continue
        ank = [p for p in (_kp(f, a) for a in ANKLES) if p is not None]
        if not ank:
            continue
        d = min(math.hypot(p[0] - f.ball.x, p[1] - f.ball.y) for p in ank) - f.ball.r
        if d <= DRIBBLE_REACH * h:
            near += 1
            scores.append(min(f.ball.score, *(p[2] for p in ank)))
    lost = 1 - (near / len(span)) if span else 1.0
    flags = ["ball_lost"] if lost > LOST_RATIO else []
    events = [SkillEvent(kind="start", tMs=round(start)), SkillEvent(kind="finish", tMs=round(finish))]
    conf = _confidence(scores, lost)
    return _result(ctx, "course_time", (finish - start) / 1000, "s", conf, events, flags, gpu_seconds)


# --- entry --------------------------------------------------------------------------------------


def score_clip(clip: KeypointClip, spec: ChallengeSpec, gpu_seconds: int = 0) -> SkillResultV1:
    """Score one clip for one challenge. Never raises on a poor clip: it flags it instead."""
    ctx = _context(clip)
    if ctx is None or ctx.height <= 0 or "no_person" in ctx.flags:
        return _empty(clip, spec, gpu_seconds)
    if spec.counter == "keepups":
        return count_keepups(ctx, gpu_seconds)
    if spec.counter == "bounces":
        return count_bounces(ctx, spec.window_s, gpu_seconds)
    if spec.counter == "wall_passes":
        return count_wall_passes(ctx, spec.window_s, gpu_seconds)
    return time_course(ctx, spec, clip.width, gpu_seconds)
