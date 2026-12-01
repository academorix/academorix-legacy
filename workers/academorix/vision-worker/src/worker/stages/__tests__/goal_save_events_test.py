"""Goals and saves from the ball track and the goal mouth (G-10, ACA-853), on synthetic tracks only.

No footage: every path below is made up in metres on a 60 x 40 m pitch at 5 fps. Each detection is a
guess below the family floor; the coach confirms it. The kinds, metric keys and the cap mirror the
TypeScript side (read from its source here, so the two can't drift).
"""

from __future__ import annotations

import copy
import json
import re
from pathlib import Path

import numpy as np

from worker.schema import FAMILY_CONFIDENCE, validate_result
from worker.stages.events import (
    GOAL_SAVE_MAX_CONFIDENCE,
    BallPath,
    PlayerPath,
    goal_save_events,
)
from worker.stages.metrics import goal_save_metrics

FPS = 5.0
L, W = 60.0, 40.0
DOMAIN = Path(__file__).parents[7] / "packages" / "academorix" / "domain" / "src" / "core" / "video"


def still(tid: str, x: float, y: float, frames, side: str, coverage: float = 1.0) -> PlayerPath:
    f = np.array(list(frames), dtype=int)
    xy = np.column_stack([np.full(len(f), x), np.full(len(f), y)]).astype(float)
    return PlayerPath(tid, side, f, xy, coverage)


def ball(points: list[tuple[int, float, float]]) -> BallPath:
    return BallPath(
        np.array([p[0] for p in points], dtype=int),
        np.array([[p[1], p[2]] for p in points], dtype=float),
    )


def shot_at_left_goal(start_frame: int, speed_mps: float, y_aim: float, end_x: float) -> list[tuple[int, float, float]]:
    """The ball from x=12 towards the left goal line, straight at ``y_aim``, one sighting a frame."""
    pts = []
    x = 12.0
    f = start_frame
    while x > end_x:
        pts.append((f, x, y_aim))
        x -= speed_mps / FPS
        f += 1
    pts.append((f, end_x, y_aim))
    return pts


def restart(frame: int) -> list[tuple[int, float, float]]:
    return [(frame, L / 2, W / 2), (frame + 1, L / 2 + 0.2, W / 2)]


SHOOTER = still("t2", 12.5, 20.0, range(0, 3), "home", coverage=0.9)
KEEPER = still("t1", 1.0, 20.0, range(0, 2000), "away", coverage=0.8)
ROLES = {"t1": "goalkeeper", "t2": "player"}


def test_a_goal_needs_the_line_and_a_restart_and_is_a_guess():
    pts = [(0, 12.4, 20.0), (1, 12.2, 20.0)] + shot_at_left_goal(2, 15.0, 20.0, -0.6) + restart(150)
    events = goal_save_events([SHOOTER], ball(pts), FPS, L, W, ROLES)
    assert [e.kind for e in events] == ["goal"]
    goal = events[0]
    assert goal.track_id == "t2"
    assert goal.x_m <= 0.0
    assert goal.confidence <= GOAL_SAVE_MAX_CONFIDENCE < FAMILY_CONFIDENCE
    assert goal.confidence == round(min(GOAL_SAVE_MAX_CONFIDENCE, 0.6 * 0.9), 2)


def test_over_the_line_without_a_restart_is_no_goal():
    pts = [(0, 12.4, 20.0)] + shot_at_left_goal(1, 15.0, 20.0, -0.6)
    assert goal_save_events([SHOOTER], ball(pts), FPS, L, W, ROLES) == []


def test_a_restart_too_late_is_no_goal():
    pts = [(0, 12.4, 20.0)] + shot_at_left_goal(1, 15.0, 20.0, -0.6) + restart(1 + int(95 * FPS))
    assert goal_save_events([SHOOTER], ball(pts), FPS, L, W, ROLES) == []


def test_a_shot_wide_of_the_posts_or_too_slow_is_neither():
    wide = [(0, 12.4, 10.0)] + shot_at_left_goal(1, 15.0, 10.0, -0.6) + restart(150)
    assert goal_save_events([SHOOTER], ball(wide), FPS, L, W, ROLES) == []
    slow = [(0, 12.4, 20.0)] + shot_at_left_goal(1, 5.0, 20.0, -0.6) + restart(400)
    assert goal_save_events([SHOOTER], ball(slow), FPS, L, W, ROLES) == []


def test_the_goalkeeper_reaches_it_and_it_stays_out_a_save():
    # Goal-bound at 15 m/s, reaches the keeper at x~1.2, then goes back out to x=8.
    pts = [(0, 12.4, 20.0)] + shot_at_left_goal(1, 15.0, 20.0, 1.2)
    last = pts[-1][0]
    pts += [(last + 1, 3.0, 22.0), (last + 2, 6.0, 25.0), (last + 3, 8.0, 27.0)]
    events = goal_save_events([SHOOTER, KEEPER], ball(pts), FPS, L, W, ROLES)
    assert [e.kind for e in events] == ["save"]
    save = events[0]
    assert save.track_id == "t1"
    assert save.confidence == round(min(GOAL_SAVE_MAX_CONFIDENCE, 0.6 * 0.8), 2)
    assert save.confidence < FAMILY_CONFIDENCE


def test_a_goalkeeper_of_the_shooters_own_side_makes_no_save():
    own = still("t1", 1.0, 20.0, range(0, 2000), "home", coverage=0.8)
    pts = [(0, 12.4, 20.0)] + shot_at_left_goal(1, 15.0, 20.0, 1.2)
    last = pts[-1][0]
    pts += [(last + 1, 3.0, 22.0), (last + 2, 6.0, 25.0)]
    assert goal_save_events([SHOOTER, own], ball(pts), FPS, L, W, ROLES) == []


def test_a_player_who_is_not_a_goalkeeper_makes_no_save():
    pts = [(0, 12.4, 20.0)] + shot_at_left_goal(1, 15.0, 20.0, 1.2)
    last = pts[-1][0]
    pts += [(last + 1, 3.0, 22.0), (last + 2, 6.0, 25.0)]
    roles = {"t1": "player", "t2": "player"}
    assert goal_save_events([SHOOTER, KEEPER], ball(pts), FPS, L, W, roles) == []


def test_a_keeper_touch_that_still_goes_in_is_a_goal_not_a_save():
    pts = [(0, 12.4, 20.0)] + shot_at_left_goal(1, 15.0, 20.0, -0.6) + restart(200)
    events = goal_save_events([SHOOTER, KEEPER], ball(pts), FPS, L, W, ROLES)
    assert [e.kind for e in events] == ["goal"]


def test_the_right_hand_goal_and_a_team_level_goal():
    # Nobody near the ball before the shot: the goal is the team's (no track).
    pts = []
    x, f = 48.0, 0
    while x < L + 0.6:
        pts.append((f, x, 20.5))
        x += 3.0
        f += 1
    pts.append((f, L + 0.6, 20.5))
    pts += restart(f + 100)
    events = goal_save_events([], ball(pts), FPS, L, W, {})
    assert [(e.kind, e.track_id) for e in events] == [("goal", None)]
    assert events[0].confidence < FAMILY_CONFIDENCE


def test_one_outcome_per_ball_and_too_few_sightings_give_nothing():
    pts = [(0, 12.4, 20.0)] + shot_at_left_goal(1, 15.0, 20.0, -0.6) + [(7, -0.8, 20.0), (8, -0.9, 20.0)] + restart(150)
    assert len(goal_save_events([SHOOTER], ball(pts), FPS, L, W, ROLES)) == 1
    assert goal_save_events([SHOOTER], ball([(0, 5.0, 20.0)]), FPS, L, W, ROLES) == []


def test_counts_per_track_only_where_there_is_one():
    pts = [(0, 12.4, 20.0)] + shot_at_left_goal(1, 15.0, 20.0, -0.6) + restart(150)
    events = goal_save_events([SHOOTER], ball(pts), FPS, L, W, ROLES)
    ms = goal_save_metrics(SHOOTER, events)
    assert [(m.metric, m.value) for m in ms] == [("goals", 1.0)]
    assert all(m.confidence < FAMILY_CONFIDENCE for m in ms)
    assert goal_save_metrics(KEEPER, events) == []


def test_a_result_with_goals_and_saves_is_valid():
    data = json.loads((DOMAIN / "fixtures" / "result-v1.json").read_text(encoding="utf-8"))
    r = copy.deepcopy(data)
    tid = r["tracks"][0]["trackId"]
    r["events"].append({"kind": "goal", "tMs": 1000, "trackId": tid, "xM": 0.0, "yM": 20.0, "confidence": 0.5})
    r["events"].append({"kind": "save", "tMs": 2000, "trackId": tid, "xM": 1.0, "yM": 20.0, "confidence": 0.4})
    r["metrics"].append({"trackId": tid, "metric": "goals", "value": 1.0, "confidence": 0.5})
    r["metrics"].append({"trackId": tid, "metric": "saves", "value": 1.0, "confidence": 0.4})
    validate_result(r)


def _ts_list(source: str, name: str) -> list[str]:
    m = re.search(rf"export const {name} = \[(.*?)\] as const", source, re.S)
    assert m, name
    return re.findall(r'"([a-z_]+)"', m.group(1))


def test_kinds_metrics_and_the_cap_match_the_typescript_side():
    from typing import get_args

    from worker.schema import EventKind, MetricKey

    ts = (DOMAIN / "result-schema.ts").read_text(encoding="utf-8")
    assert sorted(get_args(EventKind)) == sorted(_ts_list(ts, "VIDEO_EVENT_KINDS"))
    assert sorted(get_args(MetricKey)) == sorted(_ts_list(ts, "VIDEO_METRICS"))
    gs = (DOMAIN / "goals-saves.ts").read_text(encoding="utf-8")
    cap = re.search(r"VIDEO_GOAL_SAVE_DETECTED_MAX_CONFIDENCE = ([0-9.]+);", gs)
    assert cap and float(cap.group(1)) == GOAL_SAVE_MAX_CONFIDENCE
