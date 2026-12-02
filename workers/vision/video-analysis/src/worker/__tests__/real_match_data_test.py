"""The real pipeline's events-and-numbers half with and without match data (ACA-2829).

``derive_events_and_numbers`` is what ``run_real`` runs after detection, tracking, identity and the
pitch homography: paths in metres and the ball's track in, events, numbers and the match data out.
It needs no torch, rfdetr, paddle or video, so the real path's match-data wiring is proven here on
synthetic tracks; the detector itself is ``test_e2e_rfdetr.py`` (opt-in).
"""

from __future__ import annotations

import numpy as np

from worker.main import JobSpec
from worker.real import derive_events_and_numbers
from worker.stages.events import BallPath, PlayerPath, ball_events, goal_save_events, sprint_events
from worker.schema import FAMILY_CONFIDENCE
from worker.stages.matchdata import HEURISTIC_MAX_CONFIDENCE

FPS = 5.0
L, W = 60.0, 40.0
FRAMES = 200  # 40 s


def hold(tid: str, side: str, x: float, y: float, coverage: float = 0.9) -> PlayerPath:
    f = np.arange(FRAMES, dtype=int)
    return PlayerPath(tid, side, f, np.column_stack([np.full(FRAMES, x), np.full(FRAMES, y)]), coverage)


def spec(match_data=None) -> JobSpec:
    raw = {
        "jobId": "j1",
        "objectKey": "k",
        "analysisFps": FPS,
        "pitch": {"lengthM": L, "widthM": W},
        "detector": "rf-detr",
        "videoPath": "/tmp/staged.mp4",
        "speeds": {"highSpeedMps": 5.5, "sprintMps": 7.0, "sprintMinS": 1.0, "involvementRadiusM": 2.0},
    }
    if match_data is not None:
        raw["matchData"] = match_data
    return JobSpec.model_validate(raw)


PLAYERS = [
    hold("t1", "home", 2, 20),
    hold("t2", "home", 20, 20),
    hold("t3", "home", 30, 20, 0.8),
    hold("t7", "away", 58, 20),
    hold("t8", "away", 26, 24),
]
ROLES = {"t1": "goalkeeper", "t2": "player", "t3": "player", "t7": "goalkeeper", "t8": "player"}


def ball() -> BallPath:
    # With t2 for 3 frames, in flight to t3 (5 frames), with t3; then a spell at the corner flag for 4 s.
    pts = [(k, 20.3, 20.0) for k in range(3)]
    pts += [(2 + k, 20 + 10 * k / 6, 20.0) for k in range(1, 6)]
    pts += [(8 + k, 29.7, 20.0) for k in range(3)]
    pts += [(100 + k, 0.4, 0.5) for k in range(20)] + [(121, 2.4, 2.5), (122, 3.4, 3.5)]
    frames = np.array([p[0] for p in pts], dtype=int)
    order = np.argsort(frames, kind="stable")
    xy = np.array([[p[1], p[2]] for p in pts], dtype=float)[order]
    return BallPath(frames[order], xy)


MATCH_DATA = {
    "periods": [{"startMs": 0, "endMs": 20_000}, {"startMs": 20_000, "endMs": 40_000}],
    "expectedPeriods": 2,
    "setPieces": ["corner", "throw_in", "free_kick"],
    "setPieceGeometry": {"penaltyMarkM": 11, "goalAreaDepthM": 5.5, "goalAreaHalfWidthM": 9.16},
    "press": {"radiusM": 5, "minS": 1.5, "minPressers": 2},
}


def test_without_match_data_the_real_half_is_exactly_what_it_was():
    s = spec()
    events, metrics, matched = derive_events_and_numbers(s, PLAYERS, ROLES, ball(), FPS, L, W, 40_000)
    assert matched is None
    wanted = []
    for p in PLAYERS:
        wanted.extend(sprint_events(p, FPS, 7.0, 1.0))
    wanted.extend(ball_events(PLAYERS, ball(), FPS, L, W, 2.0))
    wanted.extend(goal_save_events(PLAYERS, ball(), FPS, L, W, ROLES, 2.0))
    wanted = [e for e in wanted if e.t_ms <= 40_000]
    wanted.sort(key=lambda e: (e.t_ms, e.kind, e.track_id or ""))
    assert events == wanted
    assert all(e.receiver is None and e.side is None and e.period is None for e in events)
    assert {m[1] for m in metrics} >= {"distance_m", "passes", "minutes_on_pitch", "involvements"}
    assert not any(m[1] in ("passes_received", "presses") for m in metrics)


def test_with_match_data_a_pass_has_its_receiver_and_the_periods_and_numbers_come_back():
    events, metrics, matched = derive_events_and_numbers(spec(MATCH_DATA), PLAYERS, ROLES, ball(), FPS, L, W, 40_000)
    assert matched is not None
    assert [(p.index, p.source, p.confidence) for p in matched.periods] == [(1, "spec", 1.0), (2, "spec", 1.0)]
    (p,) = [e for e in events if e.kind == "pass" and e.outcome == "complete"]
    assert (p.track_id, p.receiver, p.side, p.period, p.direction) == ("t2", "t3", "home", 1, "forward")
    assert p.end_x_m is not None and p.detail_confidence is not None
    assert p.detail_confidence <= p.confidence
    # The passes number is still completed passes; receptions are in the numbers per period.
    assert {m[0]: m[2] for m in metrics if m[1] == "passes"}["t2"] == 1.0
    received = {(m.track_id, m.period): m.value for m in matched.metrics if m.metric == "passes_received"}
    assert received[("t3", 0)] == 1.0 and received[("t3", 1)] == 1.0


def test_with_match_data_the_set_piece_is_found_and_stays_a_guess():
    events, _metrics, _matched = derive_events_and_numbers(spec(MATCH_DATA), PLAYERS, ROLES, ball(), FPS, L, W, 40_000)
    sets = [e for e in events if e.kind == "set_piece"]
    # Nobody stands near the corner flag in this scene, so there is no taker: no set piece, no guess.
    assert sets == []
    near = PLAYERS + [hold("t9", "home", 1.0, 1.0)]
    events, _metrics, _matched = derive_events_and_numbers(
        spec(MATCH_DATA), near, {**ROLES, "t9": "player"}, ball(), FPS, L, W, 40_000
    )
    (corner,) = [e for e in events if e.kind == "set_piece"]
    assert (corner.set_piece, corner.side, corner.period, corner.track_id) == ("corner", "home", 2, "t9")
    assert corner.confidence <= HEURISTIC_MAX_CONFIDENCE < FAMILY_CONFIDENCE


def test_a_sport_with_no_rules_gets_pass_detail_and_periods_only():
    plain = {"periods": [{"startMs": 0, "endMs": 40_000}], "expectedPeriods": 4}
    near = PLAYERS + [hold("t9", "home", 1.0, 1.0)]
    events, _metrics, matched = derive_events_and_numbers(
        spec(plain), near, {**ROLES, "t9": "player"}, ball(), FPS, L, W, 40_000
    )
    assert matched is not None and len(matched.periods) == 1
    assert not [e for e in events if e.kind in ("press", "set_piece")]
    assert [e for e in events if e.kind == "pass" and e.receiver == "t3"]
