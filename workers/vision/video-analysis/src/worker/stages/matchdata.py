"""Match data (``video.analysis.matchData``, ACA-2829, Vision plan sections 3 to 5): what the match
analytics need beyond the first events and numbers.

- periods (halves, quarters): the coach's marks, or the break the worker finds in the tracking;
- every event's side and period, a pass's direction against the way its team attacks;
- pressing: opponents closing a ball carrier down;
- set pieces: the ball resting at a restart spot, then played, and what followed;
- the per-player numbers per period and for the whole match, including passes received and presses.

Everything here is positions only (metres, frame indexes, the ball's track): no image, crop or
appearance feature reaches this stage, and an opponent is an anonymous track (the service keeps no
track, receiver or number for one). Press and set piece are rules with no evaluation on consented
footage yet, so each is a guess below the family floor (``HEURISTIC_MAX_CONFIDENCE``, the same number
as ``VIDEO_HEURISTIC_MAX_CONFIDENCE`` in packages/academorix/domain/src/core/video/goals-saves.ts) that a
coach confirms; passes are the least reliable ball-derived figure (the ball is seen in about one frame
in seven), so every detail carries its own confidence.
"""

from __future__ import annotations

from dataclasses import dataclass, replace
from typing import Optional, Sequence

import numpy as np

from .events import BallPath, EventOut, OWNER_RADIUS_M, PlayerPath
from .metrics import MetricOut, player_metrics
from .stats import involvements, minutes_on_pitch

# The highest confidence a press or a set piece may carry (guesses a coach confirms).
HEURISTIC_MAX_CONFIDENCE = 0.6
MAX_PERIODS = 8
# A pass is forward or backward when it gains at least this much along the pitch (metres).
DIRECTION_MIN_GAIN_M = 3.0

# Periods: a break is a stretch this long with a quarter of the usual activity or less.
BREAK_MIN_S = 120.0
BREAK_ACTIVITY_SHARE = 0.25
PERIOD_CONFIDENCE_FOUND = 0.9
PERIOD_CONFIDENCE_OFF_COUNT = 0.6
PERIOD_CONFIDENCE_NONE = 0.5

# Pressing: the nearest defenders' share of the carrier's coverage, capped by the heuristic cap.
PRESS_BASE_CONFIDENCE = 0.55
PRESS_DETAIL_SHARE = 0.9
PRESS_COOLDOWN_S = 3.0
PRESS_MAX_BALL_GAP_S = 1.0

# Set pieces: the ball rests this long inside REST_RADIUS_M, then moves at least PLAYED_M within
# PLAYED_WITHIN_S; the taker is the nearest player within TAKER_RADIUS_M of it.
REST_MIN_S = 2.0
# A free kick is a stoppage: the ball rests this long, and no opponent stands within FREE_KICK_CLEAR_M
# of it (the law keeps them away); a player standing on the ball with a marker beside him is play.
FREE_KICK_REST_MIN_S = 4.0
FREE_KICK_CLEAR_M = 5.0
REST_RADIUS_M = 0.6
REST_MAX_GAP_S = 1.5
PLAYED_M = 1.5
PLAYED_WITHIN_S = 2.0
TAKER_RADIUS_M = 3.0
CORNER_RADIUS_M = 2.0
CENTRE_RADIUS_M = 1.5
PENALTY_RADIUS_M = 1.0
TOUCHLINE_M = 1.0
SET_OUTCOME_S = 8.0
SET_BASE_CONFIDENCE = 0.5
SET_DETAIL_CONFIDENCE = 0.5


@dataclass(frozen=True)
class PeriodOut:
    index: int
    start_ms: int
    end_ms: int
    source: str  # spec | detected
    confidence: float


@dataclass(frozen=True)
class PeriodMetricOut:
    track_id: str
    period: int  # 0 = the whole match
    metric: str
    value: float
    confidence: float


@dataclass(frozen=True)
class SetPieceGeometry:
    penalty_mark_m: float = 11.0
    goal_area_depth_m: float = 5.5
    goal_area_half_width_m: float = 9.16


@dataclass(frozen=True)
class PressRule:
    radius_m: float = 5.0
    min_s: float = 1.5
    min_pressers: int = 2


# --- periods ------------------------------------------------------------------------------------


def periods_from_marks(marks: Sequence[tuple[int, int]], duration_ms: int) -> list[PeriodOut]:
    """The coach's marks as periods (source ``spec``, confidence 1): clipped to the video, in order."""
    out: list[PeriodOut] = []
    prev_end = 0
    for start, end in marks[:MAX_PERIODS]:
        start = max(start, prev_end)
        end = min(end, duration_ms)
        if end <= start:
            continue
        out.append(PeriodOut(len(out) + 1, int(start), int(end), "spec", 1.0))
        prev_end = end
    return out


def detect_periods(
    players: Sequence[PlayerPath],
    fps: float,
    duration_ms: int,
    expected_count: int = 2,
) -> list[PeriodOut]:
    """Find the breaks in the tracking and cut the video into the periods between them.

    Activity is how many outfield tracks were seen in each second. A break is a stretch of at least
    ``BREAK_MIN_S`` at a quarter of the usual activity or less (half-time, a stoppage the camera
    kept running through). Time before the first and after the last active second is not play and
    belongs to no period. With more breaks than ``expected_count - 1`` the longest ones win. The
    confidence says how well it fits: 0.9 when the number of breaks matches the sport, 0.6 when it
    does not, 0.5 when there is no break at all (one period, the whole stretch of play).
    """
    seconds = max(1, int(np.ceil(duration_ms / 1000.0)))
    seen: list[set[str]] = [set() for _ in range(seconds)]
    for p in players:
        for f in p.frames:
            s = int(f / fps)
            if 0 <= s < seconds:
                seen[s].add(p.track_id)
    activity = np.array([len(x) for x in seen], dtype=float)
    active_sec = np.where(activity > 0)[0]
    if len(active_sec) == 0:
        return []
    usual = float(np.median(activity[activity > 0]))
    low = activity <= BREAK_ACTIVITY_SHARE * usual
    first, last = int(active_sec[0]), int(active_sec[-1])
    breaks: list[tuple[int, int]] = []  # [start, end) in seconds, inside first..last
    start: Optional[int] = None
    for s in range(first, last + 2):
        is_low = s <= last and bool(low[s])
        if is_low and start is None:
            start = s
        if not is_low and start is not None:
            if s - start >= BREAK_MIN_S:
                breaks.append((start, s))
            start = None
    wanted = max(0, expected_count - 1)
    kept = sorted(sorted(breaks, key=lambda b: b[0] - b[1])[:wanted])
    edges = [first] + [x for b in kept for x in b] + [last + 1]
    out: list[PeriodOut] = []
    for k in range(0, len(edges), 2):
        a, b = edges[k], edges[k + 1]
        if b > a:
            out.append(PeriodOut(len(out) + 1, int(a * 1000), int(min(b * 1000, duration_ms)), "detected", 0.0))
    if not out:
        return []
    confidence = (
        PERIOD_CONFIDENCE_NONE
        if not breaks
        else PERIOD_CONFIDENCE_FOUND
        if len(kept) == wanted and len(breaks) == wanted
        else PERIOD_CONFIDENCE_OFF_COUNT
    )
    return [replace(p, confidence=confidence) for p in out]


def period_at(periods: Sequence[PeriodOut], t_ms: int) -> Optional[int]:
    """The period a moment falls in (1-based), or None between periods; the last end belongs to it."""
    for p in periods:
        if p.start_ms <= t_ms < p.end_ms:
            return p.index
    if periods and t_ms == periods[-1].end_ms:
        return periods[-1].index
    return None


# --- attacking direction and passes -----------------------------------------------------------


def attack_directions(
    players: Sequence[PlayerPath],
    roles: dict[str, str],
    fps: float,
    length_m: float,
    start_ms: int,
    end_ms: int,
) -> dict[str, Optional[int]]:
    """Which way each side attacks in a stretch of the video: +1 towards the high-x goal line, -1
    towards x = 0, None when it can't be told. A side defends where its goalkeeper stands; with only
    the other side's goalkeeper seen, this side attacks the opposite way. Never guessed from outfield
    positions (a side in possession is in the opponents' half)."""
    f0, f1 = start_ms * fps / 1000.0, end_ms * fps / 1000.0
    defends: dict[str, int] = {}
    for p in players:
        if roles.get(p.track_id) != "goalkeeper" or p.team_side not in ("home", "away"):
            continue
        inside = (p.frames >= f0) & (p.frames < f1)
        if not np.any(inside):
            continue
        # -1: defends the x = 0 end (attacks +1); +1: defends the far end (attacks -1).
        defends[p.team_side] = -1 if float(p.xy[inside, 0].mean()) < length_m / 2.0 else 1
    out: dict[str, Optional[int]] = {"home": None, "away": None}
    for team, other in (("home", "away"), ("away", "home")):
        if team in defends:
            out[team] = -defends[team]
        elif other in defends:
            out[team] = defends[other]
    return out


def pass_direction(start_x: float, end_x: float, attack: Optional[int]) -> Optional[str]:
    """forward / backward / lateral against the team's attacking direction; None when unknown."""
    if attack is None:
        return None
    gain = (end_x - start_x) * attack
    if gain >= DIRECTION_MIN_GAIN_M:
        return "forward"
    if gain <= -DIRECTION_MIN_GAIN_M:
        return "backward"
    return "lateral"


# --- pressing ---------------------------------------------------------------------------------


def press_events(
    players: Sequence[PlayerPath],
    ball: BallPath,
    fps: float,
    rule: PressRule,
    owner_radius_m: float = OWNER_RADIUS_M,
) -> list[EventOut]:
    """Opponents closing the ball carrier down: at least ``rule.min_pressers`` players of the other
    side within ``rule.radius_m`` of the carrier for ``rule.min_s`` seconds (ball sightings up to
    ``PRESS_MAX_BALL_GAP_S`` apart count as continuous). One event per carrier's spell, stamped when
    the press began, at the carrier's place; its track is the nearest presser then, its side the
    pressing team's. A guess: never above ``HEURISTIC_MAX_CONFIDENCE``."""
    where = {p.track_id: {int(f): p.xy[i] for i, f in enumerate(p.frames)} for p in players}
    side = {p.track_id: p.team_side for p in players}
    cov = {p.track_id: p.coverage for p in players}
    out: list[EventOut] = []
    run: Optional[dict] = None
    last_press_ms = -(10**9)

    def close(run_state: Optional[dict]) -> None:
        nonlocal last_press_ms
        if run_state is None:
            return
        if (run_state["last_s"] - run_state["start_s"]) < rule.min_s:
            return
        if run_state["start_s"] * 1000 - last_press_ms < PRESS_COOLDOWN_S * 1000:
            return
        presser = run_state["nearest"]
        confidence = min(
            HEURISTIC_MAX_CONFIDENCE,
            round(PRESS_BASE_CONFIDENCE * min(cov[run_state["carrier"]], cov[presser]), 2),
        )
        t_ms = int(round(run_state["start_s"] * 1000))
        out.append(
            EventOut(
                "press",
                t_ms,
                presser,
                round(float(run_state["xy"][0]), 2),
                round(float(run_state["xy"][1]), 2),
                confidence,
                side=side[presser],
                pressers=int(max(1, min(11, run_state["most"]))),
                detail_confidence=min(confidence, round(PRESS_DETAIL_SHARE * confidence, 2)),
            )
        )
        last_press_ms = t_ms

    for i, f in enumerate(ball.frames):
        f = int(f)
        b = ball.xy[i]
        t_s = f / fps
        carrier: Optional[str] = None
        best_d = owner_radius_m
        for tid in sorted(where):
            pos = where[tid].get(f)
            if pos is None or side[tid] not in ("home", "away"):
                continue
            d = float(np.linalg.norm(pos - b))
            if d < best_d:
                carrier, best_d = tid, d
        pressers: list[tuple[float, str]] = []
        if carrier is not None:
            cpos = where[carrier][f]
            for tid in sorted(where):
                if side[tid] in ("home", "away") and side[tid] != side[carrier]:
                    pos = where[tid].get(f)
                    if pos is not None:
                        d = float(np.linalg.norm(pos - cpos))
                        if d <= rule.radius_m:
                            pressers.append((d, tid))
        pressed = carrier is not None and len(pressers) >= rule.min_pressers
        if run is not None and (
            not pressed or run["carrier"] != carrier or t_s - run["last_s"] > PRESS_MAX_BALL_GAP_S
        ):
            close(run)
            run = None
        if pressed and carrier is not None:
            pressers.sort()
            if run is None:
                run = {
                    "carrier": carrier,
                    "start_s": t_s,
                    "last_s": t_s,
                    "xy": where[carrier][f],
                    "nearest": pressers[0][1],
                    "most": len(pressers),
                }
            else:
                run["last_s"] = t_s
                run["most"] = max(run["most"], len(pressers))
    close(run)
    return out


# --- set pieces -------------------------------------------------------------------------------


def _classify_rest(
    p: np.ndarray,
    length_m: float,
    width_m: float,
    wanted: Sequence[str],
    geo: SetPieceGeometry,
    rest_s: float,
) -> Optional[str]:
    """The set-piece type for a ball resting at ``p``, among the types the sport looks for."""
    mid_y = width_m / 2.0
    penalty = min(geo.penalty_mark_m, 0.12 * length_m)
    depth = min(geo.goal_area_depth_m, 0.06 * length_m)
    half = min(geo.goal_area_half_width_m, 0.25 * width_m)
    if "kick_off" in wanted and float(np.hypot(p[0] - length_m / 2.0, p[1] - mid_y)) <= CENTRE_RADIUS_M:
        return "kick_off"
    if "penalty" in wanted:
        for x in (penalty, length_m - penalty):
            if float(np.hypot(p[0] - x, p[1] - mid_y)) <= PENALTY_RADIUS_M:
                return "penalty"
    # The corner spot is on the touchline too: a ball resting there is a corner, never a throw-in.
    for cx in (0.0, length_m):
        for cy in (0.0, width_m):
            if float(np.hypot(p[0] - cx, p[1] - cy)) <= CORNER_RADIUS_M:
                return "corner" if "corner" in wanted else None
    if "goal_kick" in wanted and (p[0] <= depth or p[0] >= length_m - depth) and abs(p[1] - mid_y) <= half:
        return "goal_kick"
    if "throw_in" in wanted and (p[1] <= TOUCHLINE_M or p[1] >= width_m - TOUCHLINE_M):
        return "throw_in"
    if "free_kick" in wanted and rest_s >= FREE_KICK_REST_MIN_S:
        return "free_kick"
    return None


def set_piece_events(
    players: Sequence[PlayerPath],
    ball: BallPath,
    fps: float,
    length_m: float,
    width_m: float,
    wanted: Sequence[str],
    geometry: SetPieceGeometry,
    events: Sequence[EventOut] = (),
    owner_radius_m: float = OWNER_RADIUS_M,
) -> list[EventOut]:
    """Set pieces: the ball rests (``REST_MIN_S`` inside ``REST_RADIUS_M``, sightings up to
    ``REST_MAX_GAP_S`` apart) at a restart spot and is then played (``PLAYED_M`` within
    ``PLAYED_WITHIN_S``). The type comes from where it rested, among the types the sport looks for
    (``wanted``; a free kick also needs the longer rest and no opponent within ``FREE_KICK_CLEAR_M``); the taker is the nearest player within ``TAKER_RADIUS_M`` when it was played, its side
    the taking team (no taker, no event). The outcome is what the ball did next within
    ``SET_OUTCOME_S``: a ``shot`` by the taking side, or the next player to have it being a
    team-mate (``retained``) or an opponent (``lost``); none when nothing follows. A guess: never above
    ``HEURISTIC_MAX_CONFIDENCE``."""
    if not wanted or len(ball.frames) < 2:
        return []
    where = {p.track_id: {int(f): p.xy[i] for i, f in enumerate(p.frames)} for p in players}
    side = {p.track_id: p.team_side for p in players}
    cov = {p.track_id: p.coverage for p in players}
    n = len(ball.frames)
    t_s = ball.frames.astype(float) / fps
    out: list[EventOut] = []
    i = 0
    while i < n:
        j = i
        while (
            j + 1 < n
            and t_s[j + 1] - t_s[j] <= REST_MAX_GAP_S
            and float(np.linalg.norm(ball.xy[j + 1] - ball.xy[i])) <= REST_RADIUS_M
        ):
            j += 1
        rest_s = t_s[j] - t_s[i]
        k = j + 1
        if rest_s >= REST_MIN_S and k < n:
            played = False
            m = k
            while m < n and t_s[m] - t_s[j] <= PLAYED_WITHIN_S:
                if float(np.linalg.norm(ball.xy[m] - ball.xy[i])) >= PLAYED_M:
                    played = True
                    break
                m += 1
            kind = _classify_rest(ball.xy[i], length_m, width_m, wanted, geometry, rest_s) if played else None
            if kind is not None:
                f_end = int(ball.frames[j])
                taker: Optional[str] = None
                best_d = TAKER_RADIUS_M
                for tid in sorted(where):
                    pos = where[tid].get(f_end)
                    if pos is None:
                        continue
                    d = float(np.linalg.norm(pos - ball.xy[j]))
                    if d < best_d:
                        taker, best_d = tid, d
                if (
                    kind == "free_kick"
                    and taker is not None
                    and side[taker] in ("home", "away")
                    and any(
                        side[tid] in ("home", "away")
                        and side[tid] != side[taker]
                        and (pos := where[tid].get(f_end)) is not None
                        and float(np.linalg.norm(pos - ball.xy[j])) <= FREE_KICK_CLEAR_M
                        for tid in where
                    )
                ):
                    taker = None
                if taker is not None and side[taker] in ("home", "away"):
                    t_ms = int(round(float(t_s[j]) * 1000))
                    outcome: Optional[str] = None
                    for e in events:
                        if (
                            e.kind == "shot"
                            and e.track_id is not None
                            and side.get(e.track_id) == side[taker]
                            and t_ms <= e.t_ms <= t_ms + SET_OUTCOME_S * 1000
                        ):
                            outcome = "shot"
                            break
                    if outcome is None:
                        for q in range(k, n):
                            if t_s[q] - t_s[j] > SET_OUTCOME_S:
                                break
                            # Only once the ball has left the spot: a player standing beside it
                            # (the taker's marker) has not received anything.
                            if float(np.linalg.norm(ball.xy[q] - ball.xy[i])) < PLAYED_M:
                                continue
                            fq = int(ball.frames[q])
                            nearest: Optional[str] = None
                            nd = owner_radius_m
                            for tid in sorted(where):
                                if tid == taker:
                                    continue
                                pos = where[tid].get(fq)
                                if pos is None:
                                    continue
                                d = float(np.linalg.norm(pos - ball.xy[q]))
                                if d < nd:
                                    nearest, nd = tid, d
                            if nearest is not None and side[nearest] in ("home", "away"):
                                outcome = "retained" if side[nearest] == side[taker] else "lost"
                                break
                    confidence = min(HEURISTIC_MAX_CONFIDENCE, round(SET_BASE_CONFIDENCE * cov[taker], 2))
                    out.append(
                        EventOut(
                            "set_piece",
                            t_ms,
                            taker,
                            round(float(ball.xy[i][0]), 2),
                            round(float(ball.xy[i][1]), 2),
                            confidence,
                            side=side[taker],
                            outcome=outcome,
                            set_piece=kind,
                            detail_confidence=min(confidence, SET_DETAIL_CONFIDENCE),
                        )
                    )
        i = max(j + 1, i + 1)
    return out


# --- numbers per period -----------------------------------------------------------------------


def completed_only(events: Sequence[EventOut]) -> list[EventOut]:
    """The events without incomplete passes: the ones the existing numbers count (``passes`` has
    always been completed passes, so a pass the other side took does not change it)."""
    return [e for e in events if not (e.kind == "pass" and e.outcome == "incomplete")]



def _slice(path: PlayerPath, f0: float, f1: float) -> PlayerPath:
    keep = (path.frames >= f0) & (path.frames < f1)
    window = max(1.0, f1 - f0)
    return PlayerPath(
        path.track_id,
        path.team_side,
        path.frames[keep],
        path.xy[keep],
        min(1.0, float(np.count_nonzero(keep)) / window),
    )


def _ball_slice(ball: BallPath, f0: float, f1: float) -> BallPath:
    keep = (ball.frames >= f0) & (ball.frames < f1)
    return BallPath(ball.frames[keep], ball.xy[keep])


def period_metrics(
    players: Sequence[PlayerPath],
    ball: BallPath,
    events: Sequence[EventOut],
    periods: Sequence[PeriodOut],
    fps: float,
    high_speed_mps: float,
    involvement_radius_m: float,
    duration_ms: int,
) -> list[PeriodMetricOut]:
    """Each player's numbers per period (1..n) and for the whole match (0).

    The whole-match row is the number the rest of the result already carries (the same functions
    over the whole path), so the periods add up to a figure the coach has seen. A number's
    confidence is the share of the period the track was seen in, like the whole-match ones.
    ``passes`` is completed passes. ``passes_received`` and ``presses`` come from the events.
    """
    out: list[PeriodMetricOut] = []
    windows: list[tuple[int, float, float]] = [(0, 0.0, float("inf"))] + [
        (p.index, p.start_ms * fps / 1000.0, p.end_ms * fps / 1000.0) for p in periods
    ]
    completed = completed_only(events)
    for index, f0, f1 in windows:
        if index == 0:
            sliced = list(players)
            b = ball
            t0, t1 = 0, duration_ms + 1
        else:
            sliced = [_slice(p, f0, f1) for p in players]
            b = _ball_slice(ball, f0, f1)
            t0, t1 = int(round(f0 * 1000 / fps)), int(round(f1 * 1000 / fps))
        inside = [e for e in completed if t0 <= e.t_ms < t1]
        inv = involvements(sliced, b, involvement_radius_m)
        for p in sliced:
            if len(p.frames) == 0:
                continue
            conf = round(0.92 * p.coverage, 2)
            if conf <= 0:
                continue
            base: list[MetricOut] = player_metrics(p, inside, fps, high_speed_mps)
            wanted = {"distance_m", "high_speed_distance_m", "top_speed_mps", "sprints", "passes", "shots"}
            for m in base:
                if m.metric in wanted:
                    out.append(PeriodMetricOut(m.track_id, index, m.metric, m.value, m.confidence))
            out.append(PeriodMetricOut(p.track_id, index, "minutes_on_pitch", round(minutes_on_pitch(p, fps), 2), conf))
            out.append(PeriodMetricOut(p.track_id, index, "involvements", float(inv.get(p.track_id, 0)), round(conf * 0.9, 2)))
            got = sum(
                1
                for e in inside
                if e.kind == "pass" and e.outcome == "complete" and e.receiver == p.track_id
            )
            out.append(PeriodMetricOut(p.track_id, index, "passes_received", float(got), round(conf * 0.7, 2)))
            pressed = sum(1 for e in inside if e.kind == "press" and e.track_id == p.track_id)
            out.append(
                PeriodMetricOut(
                    p.track_id,
                    index,
                    "presses",
                    float(pressed),
                    min(HEURISTIC_MAX_CONFIDENCE, round(conf * 0.6, 2)),
                )
            )
    return out


# --- the whole of it --------------------------------------------------------------------------


@dataclass(frozen=True)
class MatchData:
    events: list[EventOut]
    periods: list[PeriodOut]
    metrics: list[PeriodMetricOut]


def build_match_data(
    players: Sequence[PlayerPath],
    ball: BallPath,
    roles: dict[str, str],
    events: Sequence[EventOut],
    fps: float,
    length_m: float,
    width_m: float,
    duration_ms: int,
    *,
    period_marks: Optional[Sequence[tuple[int, int]]] = None,
    expected_periods: int = 2,
    set_pieces: Sequence[str] = (),
    geometry: Optional[SetPieceGeometry] = None,
    press: Optional[PressRule] = None,
    high_speed_mps: float = 5.5,
    involvement_radius_m: float = OWNER_RADIUS_M,
) -> MatchData:
    """Add the match data to a run's events and return them with the periods and the numbers.

    ``events`` are the run's own (sprints, passes with detail, possessions, shots, goals, saves).
    Press and set-piece events are added; every event gets its side (its track's) and period, and a
    pass its direction. Confidences are the rules' own: the caller applies the uncalibrated factor
    (a missing venue calibration halves every confidence) when it writes them out, to these as to
    every other number.
    """
    periods = (
        periods_from_marks(period_marks, duration_ms)
        if period_marks
        else detect_periods(players, fps, duration_ms, expected_periods)
    )
    side = {p.track_id: p.team_side for p in players}
    added: list[EventOut] = []
    if press is not None:
        added.extend(press_events(players, ball, fps, press))
    if set_pieces:
        added.extend(
            set_piece_events(
                players, ball, fps, length_m, width_m, set_pieces, geometry or SetPieceGeometry(), events
            )
        )
    attack = {
        p.index: attack_directions(players, roles, fps, length_m, p.start_ms, p.end_ms) for p in periods
    }
    whole = attack_directions(players, roles, fps, length_m, 0, duration_ms + 1)
    enriched: list[EventOut] = []
    for e in [*events, *added]:
        index = period_at(periods, e.t_ms)
        direction = e.direction
        if e.kind == "pass" and e.end_x_m is not None and e.track_id is not None and direction is None:
            team = side.get(e.track_id, "unknown")
            ways = attack.get(index, whole) if index is not None else whole
            direction = pass_direction(e.x_m, e.end_x_m, ways.get(team)) if team in ("home", "away") else None
        enriched.append(
            replace(
                e,
                side=e.side if e.side is not None else (side.get(e.track_id) if e.track_id is not None else None),
                period=index,
                direction=direction,
            )
        )
    enriched.sort(key=lambda e: (e.t_ms, e.kind, e.track_id or ""))
    metrics = period_metrics(
        players, ball, enriched, periods, fps, high_speed_mps, involvement_radius_m, duration_ms
    )
    return MatchData(enriched, periods, metrics)


def run_match_data(
    md,
    players: Sequence[PlayerPath],
    ball: BallPath,
    roles: dict[str, str],
    events: Sequence[EventOut],
    fps: float,
    length_m: float,
    width_m: float,
    duration_ms: int,
    high_speed_mps: float,
    involvement_radius_m: float,
) -> MatchData:
    """The match data a job spec asked for (``spec.match_data``, the service sends it only while the
    academy's ``video.analysis.matchData`` flag is on): its period marks, the sport's set pieces and
    pressing rule, over the run's players, ball and events."""
    marks = [(int(p.start_ms), int(p.end_ms)) for p in md.periods] if md.periods else None
    geo = md.set_piece_geometry
    geometry = (
        SetPieceGeometry(geo.penalty_mark_m, geo.goal_area_depth_m, geo.goal_area_half_width_m)
        if geo is not None
        else SetPieceGeometry()
    )
    press = (
        PressRule(md.press.radius_m, md.press.min_s, md.press.min_pressers) if md.press is not None else None
    )
    return build_match_data(
        players,
        ball,
        roles,
        events,
        fps,
        length_m,
        width_m,
        duration_ms,
        period_marks=marks,
        expected_periods=md.expected_periods,
        set_pieces=list(md.set_pieces),
        geometry=geometry,
        press=press,
        high_speed_mps=high_speed_mps,
        involvement_radius_m=involvement_radius_m,
    )


# --- the wire form ----------------------------------------------------------------------------


def _clip(v: float) -> float:
    return round(float(min(max(v, -10.0), 200.0)), 2)


def event_wire(e: EventOut, scale: float = 1.0) -> dict:
    """An event as the result's JSON: the six original fields, then whichever match-data fields it
    has. ``scale`` is the uncalibrated-confidence factor (1 with a venue calibration)."""
    confidence = round(e.confidence * scale, 2)
    out: dict = {
        "kind": e.kind,
        "tMs": e.t_ms,
        "trackId": e.track_id,
        "xM": _clip(e.x_m),
        "yM": _clip(e.y_m),
        "confidence": confidence,
    }
    if e.side is not None:
        out["side"] = e.side
    if e.period is not None:
        out["period"] = e.period
    if e.receiver is not None:
        out["receiverTrackId"] = e.receiver
    if e.end_x_m is not None and e.end_y_m is not None:
        out["endXM"] = _clip(e.end_x_m)
        out["endYM"] = _clip(e.end_y_m)
    if e.direction is not None:
        out["direction"] = e.direction
    if e.outcome is not None:
        out["outcome"] = e.outcome
    if e.set_piece is not None:
        out["setPiece"] = e.set_piece
    if e.pressers is not None:
        out["pressers"] = e.pressers
    if e.detail_confidence is not None:
        out["detailConfidence"] = min(confidence, round(e.detail_confidence * scale, 2))
    return out


def periods_wire(periods: Sequence[PeriodOut]) -> list[dict]:
    return [
        {
            "index": p.index,
            "startMs": p.start_ms,
            "endMs": p.end_ms,
            "source": p.source,
            "confidence": p.confidence,
        }
        for p in periods
    ]


def period_metrics_wire(metrics: Sequence[PeriodMetricOut], scale: float = 1.0) -> list[dict]:
    return [
        {
            "trackId": m.track_id,
            "period": m.period,
            "metric": m.metric,
            "value": float(min(max(m.value, 0.0), 100_000.0)),
            "confidence": round(m.confidence * scale, 2),
        }
        for m in metrics
    ]
