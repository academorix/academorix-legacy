"""Events stage: sprints, passes, possession changes, shots, goals and saves from tracks and the ball.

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
    """One track's path on the pitch: frame indexes, positions (m) and coverage."""

    track_id: str
    team_side: str
    frames: np.ndarray  # frame indexes, ascending
    xy: np.ndarray  # Nx2 metres
    coverage: float  # share of the video's frames the track was seen in


@dataclass(frozen=True)
class BallPath:
    """The ball's path on the pitch: frame indexes and positions (m)."""

    frames: np.ndarray
    xy: np.ndarray


@dataclass(frozen=True)
class EventOut:
    """One detected event, before it becomes a result ``Event``."""

    kind: str
    t_ms: int
    track_id: Optional[str]
    x_m: float
    y_m: float
    confidence: float
    # Match data (``video.analysis.matchData``, ACA-2829): all absent unless the job asked for it.
    side: Optional[str] = None
    period: Optional[int] = None
    receiver: Optional[str] = None
    end_x_m: Optional[float] = None
    end_y_m: Optional[float] = None
    direction: Optional[str] = None
    outcome: Optional[str] = None
    set_piece: Optional[str] = None
    pressers: Optional[int] = None
    detail_confidence: Optional[float] = None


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


# A pass the other side takes the ball from (an incomplete pass) is a pass only when the ball travelled
# at least this far since its passer last had it, in at most PASS_MAX_S: closer, or later, it is a
# dispossession or a ball won in a loose scramble, not a pass.
MIN_PASS_M = 3.0
PASS_MAX_S = 4.0
# The confidence of a pass's match-data fields: this share of the less covered of passer and receiver.
PASS_DETAIL_SHARE = 0.7
LOST_PASS_SHARE = 0.65
LOST_DETAIL_SHARE = 0.5


def _t_ms(frame: int, fps: float) -> int:
    return int(round(frame * 1000 / fps))


def ball_events(
    players: list[PlayerPath],
    ball: BallPath,
    fps: float,
    length_m: float,
    width_m: float,
    owner_radius_m: float = OWNER_RADIUS_M,
    detail: bool = False,
) -> list[EventOut]:
    """Possession, passes and shots from who is nearest the ball, frame by frame.

    With ``detail`` (match data, ACA-2829) a pass is stamped when its passer last had the ball, at the
    ball's place then, and carries where it went (``end_x_m`` / ``end_y_m``), its receiver and
    ``complete``; a ball the other side takes inside ``PASS_MAX_S`` after at least ``MIN_PASS_M`` of
    travel is an ``incomplete`` pass with an end point and no receiver (the other side stays
    anonymous). Without it a pass is stamped at the owner change, as before.
    """
    where: dict[str, dict[int, np.ndarray]] = {
        p.track_id: {int(f): p.xy[i] for i, f in enumerate(p.frames)} for p in players
    }
    side = {p.track_id: p.team_side for p in players}
    cov = {p.track_id: p.coverage for p in players}
    out: list[EventOut] = []
    owner: Optional[str] = None
    in_goal = False
    # Where and when the owner last had the ball (detail only).
    last_f = 0
    last_b: Optional[np.ndarray] = None
    for i, f in enumerate(ball.frames):
        f = int(f)
        b = ball.xy[i]
        t_ms = _t_ms(f, fps)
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
        if best is not None and best == owner:
            last_f, last_b = f, b
        if best is None or best == owner:
            continue
        if owner is not None and side[owner] == side[best] and side[best] != "unknown":
            if detail and last_b is not None:
                conf = round(0.75 * cov[owner], 2)
                out.append(
                    EventOut(
                        "pass",
                        _t_ms(last_f, fps),
                        owner,
                        round(float(last_b[0]), 2),
                        round(float(last_b[1]), 2),
                        conf,
                        receiver=best,
                        end_x_m=round(float(b[0]), 2),
                        end_y_m=round(float(b[1]), 2),
                        outcome="complete",
                        detail_confidence=min(conf, round(PASS_DETAIL_SHARE * min(cov[owner], cov[best]), 2)),
                    )
                )
            else:
                out.append(EventOut("pass", t_ms, owner, round(float(b[0]), 2), round(float(b[1]), 2), round(0.75 * cov[owner], 2)))
        elif owner is None or side[owner] != side[best]:
            out.append(EventOut("possession", t_ms, best, round(float(b[0]), 2), round(float(b[1]), 2), round(0.75 * cov[best], 2)))
            if (
                detail
                and owner is not None
                and last_b is not None
                and side[owner] in ("home", "away")
                and side[best] in ("home", "away")
                and (f - last_f) / fps <= PASS_MAX_S
                and float(np.linalg.norm(b - last_b)) >= MIN_PASS_M
            ):
                conf = round(LOST_PASS_SHARE * cov[owner], 2)
                out.append(
                    EventOut(
                        "pass",
                        _t_ms(last_f, fps),
                        owner,
                        round(float(last_b[0]), 2),
                        round(float(last_b[1]), 2),
                        conf,
                        end_x_m=round(float(b[0]), 2),
                        end_y_m=round(float(b[1]), 2),
                        outcome="incomplete",
                        detail_confidence=min(conf, round(LOST_DETAIL_SHARE * min(cov[owner], cov[best]), 2)),
                    )
                )
        owner = best
        last_f, last_b = f, b
    return out


# Goals and saves (G-10, ACA-853): rules over the ball track and the goal mouth. Ball recall at
# distance is low (ACA-855) and the rules have no evaluation on consented footage yet, so each one
# is a guess the coach confirms on the review timeline: it never carries more than
# GOAL_SAVE_MAX_CONFIDENCE, below the family floor (0.7). The same number is
# VIDEO_GOAL_SAVE_DETECTED_MAX_CONFIDENCE in packages/academorix/domain/src/core/video/goals-saves.ts,
# and the service caps it again at ingest.
GOAL_SAVE_MAX_CONFIDENCE = 0.6
# A ball moving towards a goal line at least this fast, inside the shot zone, aimed between the
# posts, is goal-bound.
SHOT_MIN_MPS = 8.0
# The shot zone: this far from the goal line (a penalty area's depth), at most a quarter of the pitch.
SHOT_ZONE_M = 16.5
# The projected crossing may miss a post by this much and still be on target.
POST_MARGIN_M = 0.5
# The ball's centre this far past the goal line, between the posts, is over the line.
GOAL_LINE_MARGIN_M = 0.3
# What happens to a goal-bound ball (over the line, or a goalkeeper reaches it) is decided within this.
OUTCOME_WINDOW_S = 2.0
# A goal is followed by a restart at the centre spot within this many seconds.
RESTART_WINDOW_S = 90.0
# The ball rests within this radius of the centre spot for the restart: two sightings at most
# RESTART_STILL_S apart.
CENTRE_RADIUS_M = 2.0
RESTART_STILL_S = 1.0
# A goalkeeper within this distance of a goal-bound ball reached it.
KEEPER_REACH_M = 1.5
# Two ball sightings further apart than this make no speed (the ball was lost in between).
MAX_BALL_GAP_S = 0.5
# Each detection's confidence: this share of the player's coverage, then capped. A team-level goal
# (nobody had the ball before the shot) gets TEAM_GOAL_CONFIDENCE.
GOAL_SAVE_COVERAGE_SHARE = 0.6
TEAM_GOAL_CONFIDENCE = 0.4


def _capped(confidence: float) -> float:
    return round(min(GOAL_SAVE_MAX_CONFIDENCE, max(0.0, confidence)), 2)


def goal_save_events(
    players: list[PlayerPath],
    ball: BallPath,
    fps: float,
    length_m: float,
    width_m: float,
    roles: dict[str, str],
    owner_radius_m: float = OWNER_RADIUS_M,
) -> list[EventOut]:
    """Goals and saves from the ball track and the goal mouth, each a low-confidence guess.

    - goal-bound: the ball moves towards a goal line at ``SHOT_MIN_MPS`` or faster inside the shot
      zone, and its straight-line crossing of the line falls between the posts (``POST_MARGIN_M``);
    - goal: within ``OUTCOME_WINDOW_S`` the ball is over the line between the posts, and within
      ``RESTART_WINDOW_S`` after that it rests at the centre spot (the restart). It belongs to the
      last player who had the ball before the shot (nobody: a team-level goal);
    - save: the ball stays out of the goal and a goalkeeper (``roles``) of the other side than the
      shooter (any goalkeeper when the shooter is unknown) comes within ``KEEPER_REACH_M`` of it. It
      belongs to that goalkeeper.

    One outcome per goal-bound ball: after it, the scan moves past the window (and the restart).
    """
    n = len(ball.frames)
    if n < 2:
        return []
    t_s = ball.frames.astype(float) / fps
    where: dict[str, dict[int, np.ndarray]] = {
        p.track_id: {int(f): p.xy[i] for i, f in enumerate(p.frames)} for p in players
    }
    side = {p.track_id: p.team_side for p in players}
    cov = {p.track_id: p.coverage for p in players}
    keepers = sorted(tid for tid in where if roles.get(tid) == "goalkeeper")
    zone = min(SHOT_ZONE_M, length_m / 4.0)
    mid_y = width_m / 2.0
    centre = np.array([length_m / 2.0, mid_y])

    # Who had the ball at each sighting, and the last one who had it up to that sighting.
    last_owner: list[Optional[str]] = []
    current: Optional[str] = None
    for i in range(n):
        f = int(ball.frames[i])
        best: Optional[str] = None
        best_d = owner_radius_m
        for tid in sorted(where):
            pos = where[tid].get(f)
            if pos is None:
                continue
            d = float(np.linalg.norm(pos - ball.xy[i]))
            if d < best_d:
                best, best_d = tid, d
        if best is not None:
            current = best
        last_owner.append(current)

    def t_ms(i: int) -> int:
        return int(round(int(ball.frames[i]) * 1000 / fps))

    def over_line(i: int, line_x: float, out_sign: float) -> bool:
        b = ball.xy[i]
        return (b[0] - line_x) * out_sign >= GOAL_LINE_MARGIN_M and abs(b[1] - mid_y) <= GOAL_HALF_WIDTH_M

    def restart_after(j: int) -> Optional[int]:
        for r in range(j + 1, n - 1):
            if t_s[r] - t_s[j] > RESTART_WINDOW_S:
                return None
            if (
                float(np.linalg.norm(ball.xy[r] - centre)) <= CENTRE_RADIUS_M
                and float(np.linalg.norm(ball.xy[r + 1] - centre)) <= CENTRE_RADIUS_M
                and t_s[r + 1] - t_s[r] <= RESTART_STILL_S
            ):
                return r + 1
        return None

    out: list[EventOut] = []
    i = 1
    while i < n:
        dt = t_s[i] - t_s[i - 1]
        if dt <= 0 or dt > MAX_BALL_GAP_S:
            i += 1
            continue
        b = ball.xy[i]
        v = (b - ball.xy[i - 1]) / dt
        aimed: Optional[tuple[float, float]] = None
        for line_x, out_sign in ((0.0, -1.0), (length_m, 1.0)):
            if abs(b[0] - line_x) > zone or v[0] * out_sign < SHOT_MIN_MPS:
                continue
            y_cross = b[1] + v[1] * ((line_x - b[0]) / v[0])
            if abs(y_cross - mid_y) <= GOAL_HALF_WIDTH_M + POST_MARGIN_M:
                aimed = (line_x, out_sign)
                break
        if aimed is None:
            i += 1
            continue
        line_x, out_sign = aimed
        shooter = last_owner[i - 1]
        crossed: Optional[int] = None
        reached: Optional[tuple[str, int]] = None
        j = i
        while j < n and t_s[j] - t_s[i] <= OUTCOME_WINDOW_S:
            if over_line(j, line_x, out_sign):
                crossed = j
                break
            if reached is None:
                f = int(ball.frames[j])
                for k in keepers:
                    pos = where[k].get(f)
                    other_side = shooter is None or side.get(shooter) != side[k] or side[k] == "unknown"
                    if pos is not None and other_side and float(np.linalg.norm(pos - ball.xy[j])) <= KEEPER_REACH_M:
                        reached = (k, j)
                        break
            j += 1
        if crossed is not None:
            restart = restart_after(crossed)
            if restart is not None:
                bx, by = ball.xy[crossed]
                conf = (
                    _capped(GOAL_SAVE_COVERAGE_SHARE * cov[shooter])
                    if shooter is not None
                    else _capped(TEAM_GOAL_CONFIDENCE)
                )
                out.append(EventOut("goal", t_ms(crossed), shooter, round(float(bx), 2), round(float(by), 2), conf))
                i = restart + 1
                continue
            i = crossed + 1
            continue
        if reached is not None:
            k, jr = reached
            bx, by = ball.xy[jr]
            out.append(
                EventOut("save", t_ms(jr), k, round(float(bx), 2), round(float(by), 2), _capped(GOAL_SAVE_COVERAGE_SHARE * cov[k]))
            )
        # Past this goal-bound ball's window (j is the first sighting after it).
        i = max(j, i + 1)
    return out
