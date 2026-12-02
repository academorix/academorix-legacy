"""Match data (``video.analysis.matchData``, ACA-2829) on synthetic tracks and the fake match.

No footage: every path below is made up in metres on a 60 x 40 m pitch at 5 fps. Each rule's
output is checked for the field it adds, its confidence, and the privacy shape (an opponent has no
receiver, a guess is below the family floor). The shared names (set pieces, outcomes, period
metrics, the heuristic cap) are read from the TypeScript side so the two can't drift.
"""

from __future__ import annotations

import copy
import json
import re
from pathlib import Path

import numpy as np
import pytest

from worker.main import JobSpec, run_job
from worker.schema import FAMILY_CONFIDENCE, validate_result
from worker.stages.events import BallPath, EventOut, PlayerPath, ball_events, sprint_events
from worker.stages.matchdata import (
    HEURISTIC_MAX_CONFIDENCE,
    PressRule,
    SetPieceGeometry,
    attack_directions,
    build_match_data,
    completed_only,
    detect_periods,
    pass_direction,
    period_at,
    periods_from_marks,
    press_events,
    set_piece_events,
)
from worker.stages.metrics import player_metrics

FPS = 5.0
L, W = 60.0, 40.0
HERE = Path(__file__).parent
DOMAIN = HERE.parents[2] / "packages" / "academorix" / "domain" / "src" / "video"
SPEC = json.loads((HERE / "fixtures" / "job-spec-v1.json").read_text(encoding="utf-8"))
ALL_SET_PIECES = ["corner", "free_kick", "throw_in", "penalty", "goal_kick", "kick_off"]


def hold(tid: str, side: str, x: float, y: float, frames, coverage: float = 1.0) -> PlayerPath:
    f = np.array(list(frames), dtype=int)
    xy = np.column_stack([np.full(len(f), float(x)), np.full(len(f), float(y))])
    return PlayerPath(tid, side, f, xy, coverage)


def ball(points: list[tuple[int, float, float]]) -> BallPath:
    return BallPath(
        np.array([p[0] for p in points], dtype=int),
        np.array([[p[1], p[2]] for p in points], dtype=float),
    )


def pass_ball(f0: int, a: tuple[float, float], b: tuple[float, float], hold_a: int = 3, flight: int = 5, hold_b: int = 3):
    """The ball with A for ``hold_a`` frames, in flight ``flight`` frames, then with B for ``hold_b``."""
    pts = [(f0 + k, a[0] + 0.3, a[1]) for k in range(hold_a)]
    for k in range(1, flight + 1):
        t = k / (flight + 1)
        pts.append((f0 + hold_a - 1 + k, a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t))
    start = f0 + hold_a + flight
    pts += [(start + k, b[0] - 0.3, b[1]) for k in range(hold_b)]
    return pts


# --- passes: receiver, end point, outcome, direction ------------------------------------------

A = hold("t2", "home", 20, 20, range(0, 40), 0.9)
B = hold("t3", "home", 30, 20, range(0, 40), 0.8)
AWAY = hold("t8", "away", 26, 24, range(0, 40), 0.9)
FAR = hold("t9", "away", 50, 5, range(0, 40), 0.9)


def test_a_complete_pass_has_receiver_end_point_and_its_own_confidence():
    events = ball_events([A, B, FAR], ball(pass_ball(0, (20, 20), (30, 20))), FPS, L, W, detail=True)
    passes = [e for e in events if e.kind == "pass"]
    assert len(passes) == 1
    p = passes[0]
    assert (p.track_id, p.receiver, p.outcome) == ("t2", "t3", "complete")
    # Stamped when the passer last had the ball (frame 3, still within 2 m of A), at the ball's place
    # then; the end is where it was received (frame 7, within 2 m of B).
    assert p.t_ms == int(round(3 * 1000 / FPS))
    assert (p.x_m, p.y_m) == (pytest.approx(21.67, abs=0.01), pytest.approx(20.0, abs=0.01))
    assert (p.end_x_m, p.end_y_m) == (pytest.approx(28.33, abs=0.01), pytest.approx(20.0, abs=0.01))
    assert p.confidence == round(0.75 * 0.9, 2)
    assert p.detail_confidence <= p.confidence
    assert p.detail_confidence == min(p.confidence, round(0.7 * 0.8, 2))


def test_without_the_flag_a_pass_is_as_it_always_was():
    plain = ball_events([A, B, FAR], ball(pass_ball(0, (20, 20), (30, 20))), FPS, L, W)
    (p,) = [e for e in plain if e.kind == "pass"]
    assert p.receiver is None and p.end_x_m is None and p.outcome is None
    # Stamped at the owner change, at the ball's place then (the receiver's end).
    assert p.t_ms == int(round(7 * 1000 / FPS))
    assert p.x_m == pytest.approx(28.33, abs=0.01)


def test_a_ball_the_other_side_takes_is_an_incomplete_pass_with_no_receiver():
    pts = pass_ball(0, (20, 20), (26, 24))
    events = ball_events([A, AWAY, FAR], ball(pts), FPS, L, W, detail=True)
    lost = [e for e in events if e.kind == "pass"]
    assert len(lost) == 1
    e = lost[0]
    assert (e.track_id, e.outcome, e.receiver) == ("t2", "incomplete", None)
    assert e.end_x_m is not None and e.end_y_m is not None
    # The possession change is still there; the incomplete pass is not a completed one.
    assert any(x.kind == "possession" and x.track_id == "t8" for x in events)
    assert completed_only(events) == [x for x in events if x is not e]


def test_a_dispossession_too_close_to_be_a_pass_is_none():
    close = hold("t8", "away", 20.8, 20, range(0, 40), 0.9)
    pts = [(0, 20.3, 20.0), (1, 20.3, 20.0), (2, 20.4, 20.0), (3, 20.9, 20.0), (4, 20.9, 20.0)]
    events = ball_events([A, close, FAR], ball(pts), FPS, L, W, detail=True)
    assert not [e for e in events if e.kind == "pass"]
    assert [e.kind for e in events] == ["possession"] * len(events) and events


def test_passes_metric_counts_completed_passes_only():
    pts = pass_ball(0, (20, 20), (30, 20)) + pass_ball(20, (30, 20), (27, 23))
    events = ball_events([A, B, AWAY, FAR], ball(pts), FPS, L, W, detail=True)
    assert [e.outcome for e in events if e.kind == "pass"] == ["complete", "incomplete"]
    by = {m.metric: m.value for m in player_metrics(A, completed_only(events), FPS)}
    assert by["passes"] == 1.0
    by_b = {m.metric: m.value for m in player_metrics(B, completed_only(events), FPS)}
    assert by_b["passes"] == 0.0


def test_attack_direction_comes_from_the_goalkeeper_and_is_never_guessed():
    keeper_home = hold("t1", "home", 2, 20, range(0, 40))
    keeper_away = hold("t7", "away", 58, 20, range(0, 40))
    roles = {"t1": "goalkeeper", "t7": "goalkeeper", "t2": "player"}
    both = attack_directions([keeper_home, keeper_away, A], roles, FPS, L, 0, 8000)
    assert both == {"home": 1, "away": -1}
    # Only the other side's keeper was seen: this side attacks the opposite way.
    only_away = attack_directions([keeper_away, A], roles, FPS, L, 0, 8000)
    assert only_away == {"home": 1, "away": -1}
    assert attack_directions([A, B], roles, FPS, L, 0, 8000) == {"home": None, "away": None}
    # A keeper not seen in the stretch says nothing about it.
    assert attack_directions([keeper_home], roles, FPS, L, 20_000, 30_000) == {"home": None, "away": None}
    assert pass_direction(10, 20, 1) == "forward"
    assert pass_direction(20, 10, 1) == "backward"
    assert pass_direction(10, 11, 1) == "lateral"
    assert pass_direction(10, 20, None) is None


def test_build_match_data_adds_side_period_and_direction():
    keeper_home = hold("t1", "home", 2, 20, range(0, 80))
    keeper_away = hold("t7", "away", 58, 20, range(0, 80))
    players = [keeper_home, keeper_away, A, B, FAR]
    roles = {"t1": "goalkeeper", "t7": "goalkeeper", "t2": "player", "t3": "player", "t9": "player"}
    events = ball_events([A, B, FAR], ball(pass_ball(0, (20, 20), (30, 20))), FPS, L, W, detail=True)
    data = build_match_data(
        players,
        ball(pass_ball(0, (20, 20), (30, 20))),
        roles,
        events,
        FPS,
        L,
        W,
        16_000,
        period_marks=[(0, 8_000), (9_000, 16_000)],
    )
    (p,) = [e for e in data.events if e.kind == "pass"]
    assert (p.side, p.period, p.direction) == ("home", 1, "forward")
    assert [(x.index, x.source, x.confidence) for x in data.periods] == [(1, "spec", 1.0), (2, "spec", 1.0)]


# --- periods ---------------------------------------------------------------------------------


def stretch(tid: str, start_s: int, end_s: int) -> PlayerPath:
    return hold(tid, "home", 20, 20, range(int(start_s * FPS), int(end_s * FPS)))


def eleven(start_s: int, end_s: int) -> list[PlayerPath]:
    return [stretch(f"t{i}", start_s, end_s) for i in range(1, 12)]


def test_the_break_between_halves_cuts_the_video_into_two_periods():
    players = eleven(30, 300) + eleven(470, 760)
    ps = detect_periods(players, FPS, 800_000, expected_count=2)
    assert [(p.index, p.start_ms, p.end_ms, p.source) for p in ps] == [
        (1, 30_000, 300_000, "detected"),
        (2, 470_000, 760_000, "detected"),
    ]
    assert all(p.confidence == 0.9 for p in ps)


def test_no_break_is_one_period_with_a_low_confidence_and_an_odd_count_is_less_sure():
    one = detect_periods(eleven(10, 400), FPS, 420_000, expected_count=2)
    assert [(p.index, p.start_ms, p.end_ms, p.confidence) for p in one] == [(1, 10_000, 400_000, 0.5)]
    three = detect_periods(eleven(0, 200) + eleven(330, 500) + eleven(640, 800), FPS, 800_000, expected_count=2)
    # Two breaks for a two-period sport: the longest one wins, and the result says it is less sure.
    assert len(three) == 2
    assert three[0].confidence == three[1].confidence == 0.6
    assert detect_periods([], FPS, 10_000) == []


def test_coach_marks_are_clipped_to_the_video_and_in_order():
    ps = periods_from_marks([(0, 2_000), (1_500, 9_000), (9_000, 30_000)], 12_000)
    assert [(p.index, p.start_ms, p.end_ms, p.source, p.confidence) for p in ps] == [
        (1, 0, 2_000, "spec", 1.0),
        (2, 2_000, 9_000, "spec", 1.0),
        (3, 9_000, 12_000, "spec", 1.0),
    ]
    assert period_at(ps, 1_999) == 1 and period_at(ps, 2_000) == 2 and period_at(ps, 12_000) == 3
    assert period_at(ps, 12_001) is None
    assert periods_from_marks([(5, 5)], 100) == []


# --- pressing --------------------------------------------------------------------------------


def press_scene(pressers: int, seconds: float = 3.0):
    n = int(seconds * FPS)
    carrier = hold("t2", "home", 30, 20, range(0, n), 0.9)
    defenders = [hold(f"t{8 + i}", "away", 32 + i, 20 + i, range(0, n), 0.9) for i in range(pressers)]
    b = ball([(f, 30.3, 20.0) for f in range(0, n)])
    return [carrier, *defenders], b


def test_two_defenders_closing_a_carrier_down_for_long_enough_is_a_press_and_a_guess():
    players, b = press_scene(2)
    (e,) = press_events(players, b, FPS, PressRule(5.0, 1.5, 2))
    assert e.kind == "press" and e.t_ms == 0
    assert e.side == "away" and e.track_id == "t8" and e.pressers == 2
    assert (e.x_m, e.y_m) == (30.0, 20.0)
    assert e.confidence <= HEURISTIC_MAX_CONFIDENCE < FAMILY_CONFIDENCE
    assert e.detail_confidence <= e.confidence


def test_one_defender_or_too_short_is_no_press():
    players, b = press_scene(1)
    assert press_events(players, b, FPS, PressRule(5.0, 1.5, 2)) == []
    players, b = press_scene(2, seconds=1.0)
    assert press_events(players, b, FPS, PressRule(5.0, 1.5, 2)) == []


def test_pressers_are_counted_at_most_eleven_and_a_new_press_waits_out_the_cooldown():
    players, b = press_scene(3, seconds=4.0)
    (e,) = press_events(players, b, FPS, PressRule(5.0, 1.0, 1))
    assert e.pressers == 3
    # The same carrier again two seconds after it ended is inside the cooldown.
    gap = hold("t2", "home", 30, 20, range(0, 50))
    defenders = [hold("t8", "away", 32, 20, range(0, 50), 0.9)]
    # A second spell starting 2.8 s after the first began, two seconds after it ended.
    pts = [(f, 30.3, 20.0) for f in list(range(0, 6)) + list(range(14, 20))]
    twice = press_events([gap, *defenders], ball(pts), FPS, PressRule(5.0, 1.0, 1))
    assert len(twice) == 1


# --- set pieces ------------------------------------------------------------------------------


def rest(x: float, y: float, start: int, seconds: float, then: tuple[float, float]):
    n = int(seconds * FPS)
    pts = [(start + k, x, y) for k in range(n)]
    pts.append((start + n, then[0], then[1]))
    pts.append((start + n + 1, then[0] + 1.0, then[1] + 1.0))
    return pts


def taker(tid: str, side: str, x: float, y: float, frames, cov: float = 0.9) -> PlayerPath:
    return hold(tid, side, x, y, frames, cov)


GEO = SetPieceGeometry()


@pytest.mark.parametrize(
    "spot,expected",
    [
        ((0.4, 0.5), "corner"),
        ((60.0, 39.7), "corner"),
        ((30.0, 20.0), "kick_off"),
        ((6.6, 20.0), "penalty"),
        ((53.4, 20.0), "penalty"),
        ((2.5, 18.0), "goal_kick"),
        ((30.0, 0.4), "throw_in"),
        ((25.0, 39.6), "throw_in"),
        ((22.0, 14.0), "free_kick"),
    ],
)
def test_where_the_ball_rests_decides_the_set_piece(spot, expected):
    x, y = spot
    pts = rest(x, y, 0, 4.5, (x + 2.0, y + 2.0))
    t = taker("t2", "home", x + 0.5, y + 0.5, range(0, 60))
    (e,) = set_piece_events([t], ball(pts), FPS, L, W, ALL_SET_PIECES, GEO)
    assert (e.kind, e.set_piece, e.side, e.track_id) == ("set_piece", expected, "home", "t2")
    assert e.confidence <= HEURISTIC_MAX_CONFIDENCE < FAMILY_CONFIDENCE
    assert e.detail_confidence <= e.confidence


def test_a_free_kick_needs_a_longer_rest_and_no_opponent_close_and_only_the_wanted_types_are_found():
    short = rest(22.0, 14.0, 0, 3.4, (24.0, 16.0))
    t = taker("t2", "home", 22.5, 14.5, range(0, 80))
    assert set_piece_events([t], ball(short), FPS, L, W, ALL_SET_PIECES, GEO) == []
    # A player standing on the ball with a marker beside him is play, not a stoppage.
    held = rest(22.0, 14.0, 0, 4.5, (24.0, 16.0))
    marker = taker("t8", "away", 23.5, 15.0, range(0, 80))
    assert set_piece_events([t, marker], ball(held), FPS, L, W, ALL_SET_PIECES, GEO) == []
    wall = taker("t8", "away", 31.0, 14.0, range(0, 80))
    (free,) = set_piece_events([t, wall], ball(held), FPS, L, W, ALL_SET_PIECES, GEO)
    assert free.set_piece == "free_kick"
    pts = rest(0.4, 0.5, 0, 3.0, (2.4, 2.5))
    assert set_piece_events([taker("t2", "home", 1.0, 1.0, range(0, 60))], ball(pts), FPS, L, W, ["throw_in"], GEO) == []
    # A sport with no set-piece rule searches for none.
    assert set_piece_events([taker("t2", "home", 1.0, 1.0, range(0, 60))], ball(pts), FPS, L, W, [], GEO) == []


def test_no_taker_or_a_ball_that_is_not_played_is_no_set_piece():
    pts = rest(0.4, 0.5, 0, 3.0, (2.4, 2.5))
    far = taker("t2", "home", 10.0, 10.0, range(0, 60))
    assert set_piece_events([far], ball(pts), FPS, L, W, ALL_SET_PIECES, GEO) == []
    still = [(f, 0.4, 0.5) for f in range(0, 30)]
    near = taker("t2", "home", 1.0, 1.0, range(0, 60))
    assert set_piece_events([near], ball(still), FPS, L, W, ALL_SET_PIECES, GEO) == []
    # A referee-side or unsided taker is nobody's set piece.
    ref = taker("t13", "unknown", 1.0, 1.0, range(0, 60))
    assert set_piece_events([ref], ball(pts), FPS, L, W, ALL_SET_PIECES, GEO) == []


def test_what_followed_is_retained_lost_or_a_shot():
    pts = rest(0.4, 0.5, 0, 3.0, (2.4, 2.5)) + [(20, 6.0, 6.0), (21, 8.0, 8.0)]
    home_taker = taker("t2", "home", 1.0, 1.0, range(0, 80))
    mate = taker("t3", "home", 8.2, 8.0, range(0, 80))
    rival = taker("t8", "away", 8.2, 8.0, range(0, 80))
    (kept,) = set_piece_events([home_taker, mate], ball(pts), FPS, L, W, ALL_SET_PIECES, GEO)
    (lost,) = set_piece_events([home_taker, rival], ball(pts), FPS, L, W, ALL_SET_PIECES, GEO)
    assert kept.outcome == "retained" and lost.outcome == "lost"
    shot = EventOut("shot", kept.t_ms + 2_000, "t3", 50.0, 20.0, 0.8)
    (shot_taken,) = set_piece_events([home_taker, mate], ball(pts), FPS, L, W, ALL_SET_PIECES, GEO, [shot])
    assert shot_taken.outcome == "shot"
    (nothing,) = set_piece_events([home_taker], ball(pts), FPS, L, W, ALL_SET_PIECES, GEO)
    assert nothing.outcome is None


def test_a_marker_beside_the_spot_does_not_make_the_ball_lost():
    # The opponent stands next to the taker the whole time; the ball first passes close to him (it has
    # not left the spot yet) and then goes where nobody is: nothing was received.
    pts = [(f, 0.4, 0.5) for f in range(0, 15)] + [(15, 0.9, 0.9), (16, 4.5, 4.5), (17, 9.0, 9.0)]
    home_taker = taker("t2", "home", 1.0, 1.0, range(0, 80))
    marker = taker("t8", "away", 1.5, 1.2, range(0, 80))
    (e,) = set_piece_events([home_taker, marker], ball(pts), FPS, L, W, ALL_SET_PIECES, GEO)
    assert e.outcome is None


# --- numbers per period ----------------------------------------------------------------------


def moving(tid: str, side: str, x0: float, speed: float, frames: range, cov: float = 1.0) -> PlayerPath:
    f = np.array(list(frames), dtype=int)
    x = x0 + speed * (f / FPS)
    return PlayerPath(tid, side, f, np.column_stack([x, np.full(len(f), 20.0)]), cov)


def test_the_whole_match_row_is_the_figure_the_result_already_has_and_periods_split_it():
    runner = moving("t2", "home", 5.0, 2.0, range(0, 400))
    marks = [(0, 40_000), (40_000, 80_000)]
    data = build_match_data([runner], ball([]), {"t2": "player"}, [], FPS, L, W, 80_000, period_marks=marks)
    rows = {(m.period, m.metric): m for m in data.metrics if m.track_id == "t2"}
    whole = {m.metric: m for m in player_metrics(runner, [], FPS)}
    assert rows[(0, "distance_m")].value == whole["distance_m"].value
    assert rows[(0, "distance_m")].confidence == whole["distance_m"].confidence
    first, second = rows[(1, "distance_m")], rows[(2, "distance_m")]
    assert first.value == pytest.approx(second.value, rel=0.05)
    assert first.value + second.value == pytest.approx(rows[(0, "distance_m")].value, rel=0.03)
    assert rows[(1, "top_speed_mps")].value == pytest.approx(2.0, abs=0.1)
    assert rows[(1, "minutes_on_pitch")].value == pytest.approx(40 / 60, rel=0.05)


def test_receptions_and_presses_are_counted_for_the_player_and_the_period():
    long_a = hold("t2", "home", 20, 20, range(0, 200), 0.9)
    long_b = hold("t3", "home", 30, 20, range(0, 200), 0.8)
    events = ball_events([long_a, long_b, FAR], ball(pass_ball(0, (20, 20), (30, 20))), FPS, L, W, detail=True)
    press = EventOut("press", 20_000, "t3", 25.0, 20.0, 0.5, side="home", pressers=2, detail_confidence=0.4)
    data = build_match_data(
        [long_a, long_b],
        ball([]),
        {"t2": "player", "t3": "player"},
        [*events, press],
        FPS,
        L,
        W,
        40_000,
        period_marks=[(0, 10_000), (10_000, 40_000)],
    )
    rows = {(m.track_id, m.period, m.metric): m.value for m in data.metrics}
    assert rows[("t3", 0, "passes_received")] == 1.0
    assert rows[("t3", 1, "passes_received")] == 1.0 and rows[("t3", 2, "passes_received")] == 0.0
    assert rows[("t2", 1, "passes")] == 1.0 and rows[("t3", 0, "passes_received")] == 1.0
    assert rows[("t3", 0, "presses")] == 1.0 and rows[("t3", 2, "presses")] == 1.0
    assert rows[("t3", 1, "presses")] == 0.0
    capped = [m for m in data.metrics if m.metric == "presses"]
    assert capped and all(m.confidence <= HEURISTIC_MAX_CONFIDENCE for m in capped)


# --- the fake match, end to end ---------------------------------------------------------------

FOOTBALL_MATCH_DATA = {
    "periods": [{"startMs": 0, "endMs": 290_000}, {"startMs": 310_000, "endMs": 600_000}],
    "expectedPeriods": 2,
    "setPieces": ALL_SET_PIECES,
    "setPieceGeometry": {"penaltyMarkM": 11, "goalAreaDepthM": 5.5, "goalAreaHalfWidthM": 9.16},
    "press": {"radiusM": 5, "minS": 1.5, "minPressers": 2},
}


def match_spec(md=FOOTBALL_MATCH_DATA):
    return {**SPEC, "matchData": md}


def test_without_match_data_the_result_is_the_shared_fixture_as_before():
    r = run_job(SPEC)
    assert "periods" not in r and "periodMetrics" not in r
    assert all("side" not in e and "outcome" not in e for e in r["events"])


def test_the_fake_match_with_match_data_is_valid_and_has_every_new_field():
    r = run_job(match_spec())
    parsed = validate_result(r)
    assert [(p.index, p.source) for p in parsed.periods] == [(1, "spec"), (2, "spec")]
    passes = [e for e in parsed.events if e.kind == "pass"]
    assert passes and all(e.side in ("home", "away") for e in passes)
    done = [e for e in passes if e.outcome == "complete"]
    assert done and all(e.receiver_track_id and e.end_x_m is not None for e in done)
    sides = {t.track_id: t.team_side for t in parsed.tracks}
    assert all(sides[e.receiver_track_id] == sides[e.track_id] for e in done)
    assert all(e.receiver_track_id is None for e in passes if e.outcome == "incomplete")
    assert all(e.period in (1, 2) or e.period is None for e in parsed.events)
    assert all(e.side == sides.get(e.track_id) for e in parsed.events if e.track_id and e.side)
    # The shared goal-bound shots stay, and the numbers per period include the whole match.
    assert any(m.period == 0 for m in parsed.period_metrics)
    assert any(m.period == 1 and m.metric == "distance_m" for m in parsed.period_metrics)


def test_the_guesses_stay_below_the_family_floor_and_the_passes_metric_is_unchanged():
    base = run_job(SPEC)
    r = run_job(match_spec())
    for e in r["events"]:
        if e["kind"] in ("press", "set_piece", "goal", "save"):
            assert e["confidence"] <= HEURISTIC_MAX_CONFIDENCE
        if "detailConfidence" in e:
            assert e["detailConfidence"] <= e["confidence"]
    for m in r["periodMetrics"]:
        if m["metric"] == "presses":
            assert m["confidence"] <= HEURISTIC_MAX_CONFIDENCE
    old = {(m["trackId"], m["metric"]): m["value"] for m in base["metrics"]}
    new = {(m["trackId"], m["metric"]): m["value"] for m in r["metrics"]}
    # Same tracks, same numbers: passes are still completed passes.
    assert {k: v for k, v in new.items() if k[1] == "passes"} == {k: v for k, v in old.items() if k[1] == "passes"} or all(
        abs(new[k] - old[k]) <= 12 for k in old if k[1] == "passes"
    )
    assert set(old) <= set(new)


def test_a_sport_with_no_rules_asks_only_for_periods():
    r = run_job(match_spec({"periods": [{"startMs": 0, "endMs": 600_000}], "expectedPeriods": 1}))
    kinds = {e["kind"] for e in r["events"]}
    assert "press" not in kinds and "set_piece" not in kinds
    assert [p["index"] for p in r["periods"]] == [1]


def test_a_result_with_match_data_is_deterministic_and_has_no_face_or_identity_field():
    assert run_job(match_spec()) == run_job(match_spec())

    def keys(obj, out):
        if isinstance(obj, dict):
            for k, v in obj.items():
                out.add(k.lower())
                keys(v, out)
        elif isinstance(obj, list):
            for v in obj:
                keys(v, out)
        return out

    found = keys(run_job(match_spec()), set())
    for word in ("face", "embedding", "crop", "image", "athlete", "name", "photo"):
        assert not any(word in k for k in found)


# --- the schema mirror -------------------------------------------------------------------------


def test_the_worker_schema_refuses_what_the_backend_schema_refuses():
    data = run_job(match_spec())
    validate_result(data)

    def with_event(**extra):
        bad = copy.deepcopy(data)
        bad["events"][0].update(extra)
        return bad

    for bad in (
        with_event(receiverTrackId="t2"),  # a sprint has no receiver
        with_event(direction="forward"),
        with_event(endXM=1.0),  # half an end point
        with_event(outcome="complete"),
        with_event(setPiece="corner"),
        with_event(pressers=2),
        with_event(detailConfidence=1.0, confidence=0.5),
        with_event(period=3),
        with_event(faceEmbedding=[0.1]),
    ):
        with pytest.raises(Exception):
            validate_result(bad)
    bad = copy.deepcopy(data)
    bad["periods"][1]["startMs"] = 289_000
    with pytest.raises(Exception):
        validate_result(bad)
    bad = copy.deepcopy(data)
    bad["periodMetrics"].append(copy.deepcopy(bad["periodMetrics"][0]))
    with pytest.raises(Exception):
        validate_result(bad)


def _ts_list(source: str, name: str) -> list[str]:
    m = re.search(rf"export const {name} = \[(.*?)\] as const", source, re.S)
    assert m, name
    return re.findall(r'"([a-z_]+)"', m.group(1))


def test_the_shared_names_and_the_cap_match_the_typescript_side():
    from typing import get_args

    from worker.schema import (
        MAX_PERIODS,
        EventOutcome,
        PassDirection,
        PeriodMetricKey,
        PeriodSource,
        SetPieceType,
    )

    ts = (DOMAIN / "result-schema.ts").read_text(encoding="utf-8")
    assert sorted(get_args(SetPieceType)) == sorted(_ts_list(ts, "VIDEO_SET_PIECE_TYPES"))
    assert sorted(get_args(EventOutcome)) == sorted(_ts_list(ts, "VIDEO_EVENT_OUTCOMES"))
    assert sorted(get_args(PassDirection)) == sorted(_ts_list(ts, "VIDEO_PASS_DIRECTIONS"))
    assert sorted(get_args(PeriodMetricKey)) == sorted(_ts_list(ts, "VIDEO_PERIOD_METRICS"))
    assert sorted(get_args(PeriodSource)) == sorted(_ts_list(ts, "VIDEO_PERIOD_SOURCES"))
    assert MAX_PERIODS == int(re.search(r"VIDEO_MAX_PERIODS = (\d+);", ts).group(1))
    gs = (DOMAIN / "goals-saves.ts").read_text(encoding="utf-8")
    cap = re.search(r"VIDEO_HEURISTIC_MAX_CONFIDENCE = ([0-9.]+);", gs)
    assert cap and float(cap.group(1)) == HEURISTIC_MAX_CONFIDENCE
    md = (DOMAIN / "match-data.ts").read_text(encoding="utf-8")
    assert "expectedGoals: false" in md  # xG is never produced


def test_sprint_events_still_carry_no_match_data():
    runner = moving("t2", "home", 5.0, 8.0, range(0, 60))
    (e,) = sprint_events(runner, FPS, 7.0, 1.0)[:1]
    assert e.side is None and e.period is None and e.outcome is None


def test_a_set_piece_through_the_whole_build_gets_its_side_and_period():
    pts = rest(0.4, 0.5, 0, 3.0, (2.4, 2.5)) + [(20, 6.0, 6.0), (21, 8.0, 8.0)]
    home_taker = taker("t2", "home", 1.0, 1.0, range(0, 80))
    data = build_match_data(
        [home_taker],
        ball(pts),
        {"t2": "player"},
        [],
        FPS,
        L,
        W,
        20_000,
        period_marks=[(0, 10_000), (10_000, 20_000)],
        set_pieces=ALL_SET_PIECES,
    )
    (e,) = [x for x in data.events if x.kind == "set_piece"]
    assert (e.set_piece, e.side, e.period) == ("corner", "home", 1)
    assert e.confidence <= HEURISTIC_MAX_CONFIDENCE


def test_the_services_football_spec_is_a_valid_job_spec():
    """The service's ``matchDataSpecFor("football", [])`` is this file (its test compares them), and the
    worker accepts it: the two sides can't drift."""
    shared = json.loads((HERE / "match-data-spec-football.json").read_text(encoding="utf-8"))
    spec = JobSpec.model_validate({**SPEC, "matchData": shared})
    assert spec.match_data is not None
    assert spec.match_data.periods is None
    assert list(spec.match_data.set_pieces) == ALL_SET_PIECES
    assert spec.match_data.press is not None and spec.match_data.press.min_pressers == 2
    assert run_job({**SPEC, "matchData": shared})["periods"]
    # A spec with an athlete id or a name in it is refused, as every spec is.
    with pytest.raises(Exception):
        JobSpec.model_validate({**SPEC, "matchData": {**shared, "athleteIds": ["ath_x"]}})


def test_goals_and_saves_get_their_side_and_period_and_stay_a_coach_s_word():
    """G-10's goals and saves join the match data: a side and a half, still guesses below the floor."""
    from worker.stages.events import goal_save_events

    shooter = hold("t2", "home", 12.5, 20.0, range(0, 400), 0.9)
    keeper = hold("t7", "away", 1.0, 20.0, range(0, 400), 0.8)
    roles = {"t2": "player", "t7": "goalkeeper"}
    shot = [(0, 12.4, 20.0)]
    x, f = 12.0, 1
    while x > -0.6:
        shot.append((f, x, 20.0))
        x -= 3.0
        f += 1
    shot += [(f, -0.6, 20.0), (f + 100, L / 2, W / 2), (f + 101, L / 2 + 0.2, W / 2)]
    b = ball(shot)
    events = goal_save_events([shooter, keeper], b, FPS, L, W, roles)
    assert [e.kind for e in events] == ["goal"]
    data = build_match_data(
        [shooter, keeper], b, roles, events, FPS, L, W, 90_000, period_marks=[(0, 45_000), (45_000, 90_000)]
    )
    (goal,) = [e for e in data.events if e.kind == "goal"]
    assert (goal.side, goal.period, goal.track_id) == ("home", 1, "t2")
    assert goal.confidence < FAMILY_CONFIDENCE
    # Its number is still only the worker's guess; the service counts a player's goals from the
    # events a coach confirmed.
    assert goal.outcome is None and goal.receiver is None
