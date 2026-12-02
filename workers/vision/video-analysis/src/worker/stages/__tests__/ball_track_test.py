"""The ball tracker (ACA-855): one consistent ball, short gaps filled, long gaps left open."""

from __future__ import annotations

import pytest

from worker.detectors.base import Detection
from worker.stages.ball_track import FILL_SCORE_SHARE, MAX_GAP_S, REACQUIRE_SCORE, BallTracker

FPS = 5.0
W = 1920
STEP = 1000 / FPS


def ball(cx: float, cy: float, score: float = 0.5, r: float = 4.0) -> Detection:
    return Detection(cls="ball", score=score, box=(cx - r, cy - r, cx + r, cy + r))


def feed(tr: BallTracker, i: int, *cands: Detection, tiled: bool = False):
    return tr.update(i, int(round(i * STEP)), list(cands), tiled=tiled)


def test_a_one_frame_gap_is_filled_halfway_between_its_neighbours():
    tr = BallTracker(FPS, W)
    feed(tr, 0, ball(100, 200, 0.8))
    feed(tr, 1)
    feed(tr, 2, ball(140, 220, 0.6))
    assert [f.frame_index for f in tr.fixes] == [0, 1, 2]
    mid = tr.fixes[1]
    assert mid.source == "filled"
    assert (mid.cx, mid.cy) == (120.0, 210.0)
    assert mid.score == pytest.approx(0.6 * FILL_SCORE_SHARE)
    assert mid.t_ms == 200
    assert tr.counts() == {"detected": 2, "tiled": 0, "filled": 1}


def test_a_gap_longer_than_the_fill_window_is_left_open():
    tr = BallTracker(FPS, W)
    feed(tr, 0, ball(100, 200))
    last = int(MAX_GAP_S * FPS) + 2
    feed(tr, last, ball(120, 200))
    assert [f.frame_index for f in tr.fixes] == [0, last]
    assert tr.counts()["filled"] == 0


def test_nothing_is_guessed_past_the_last_fix():
    tr = BallTracker(FPS, W)
    feed(tr, 0, ball(100, 200))
    for i in range(1, 6):
        feed(tr, i)
    assert [f.frame_index for f in tr.fixes] == [0]


def test_the_candidate_nearest_the_last_fix_wins_over_a_stronger_far_one():
    tr = BallTracker(FPS, W)
    feed(tr, 0, ball(500, 500, 0.5))
    fix = feed(tr, 1, ball(1800, 100, 0.55), ball(520, 505, 0.3))  # a far "ball" (a head, a marking)
    assert fix is not None and fix.cx == 520


def test_a_far_weak_candidate_is_dropped_but_a_strong_one_is_taken_as_the_ball_again():
    tr = BallTracker(FPS, W)
    feed(tr, 0, ball(100, 100, 0.5))
    assert feed(tr, 1, ball(1800, 900, REACQUIRE_SCORE - 0.05)) is None
    again = feed(tr, 2, ball(1800, 900, REACQUIRE_SCORE + 0.05))
    assert again is not None and again.cx == 1800
    # The frame between was filled across the jump only because the gap (2 frames) is short.
    assert [f.source for f in tr.fixes] == ["detected", "filled", "detected"]


def test_with_no_ball_yet_the_best_candidate_starts_the_path():
    tr = BallTracker(FPS, W)
    fix = feed(tr, 3, ball(10, 10, 0.3), ball(900, 400, 0.7), tiled=True)
    assert fix is not None and fix.cx == 900 and fix.source == "tiled"


def test_the_search_window_follows_the_last_fix_and_closes_with_the_gap():
    tr = BallTracker(FPS, W)
    assert tr.search_window(1) is None and not tr.has_recent_ball(1)
    feed(tr, 0, ball(300, 300))
    win = tr.search_window(1)
    assert win is not None and win[0] == (300.0, 300.0) and win[1] > 0
    assert tr.has_recent_ball(int(MAX_GAP_S * FPS))
    assert not tr.has_recent_ball(int(MAX_GAP_S * FPS) + 1)
    assert tr.search_window(int(MAX_GAP_S * FPS) + 1) is None


def test_a_filled_point_makes_a_ball_detection_with_the_interpolated_size():
    tr = BallTracker(FPS, W)
    feed(tr, 0, ball(100, 100, 0.8, r=4))
    feed(tr, 2, ball(120, 100, 0.8, r=6))
    d = tr.fixes[1].as_detection()
    assert d.cls == "ball"
    assert d.box == (105.0, 95.0, 115.0, 105.0)
