"""The real pipeline's pure parts, without torch / rfdetr / paddle: stats, calibration, kit
colour, shirt-number parsing, the job spec, the uncalibrated rule. The heavy run itself is
``test_e2e_rfdetr.py`` (opt-in, skipped without weights and the sample)."""

from __future__ import annotations

import numpy as np
import pytest

from worker.detectors.kit import kit_colour, torso_view
from worker.detectors.ocr import PrecomputedReader, parse_number
from worker.detectors.base import Detection, Frame
from worker.main import JobSpec, run_job
from worker.real import UNCALIBRATED_CONFIDENCE, RunReport, _assign_goalkeepers, keep_squad_numbers
from worker.stages.events import MAX_STEP_MPS, BallPath, PlayerPath, speeds, sprint_events
from worker.stages.metrics import player_metrics
from worker.stages.frames import NotConfigured
from worker.stages.identity import IdentifiedTrack, kmeans2_farthest
from worker.stages.pitch import apply_homography, homography_from_calibration
from worker.stages.stats import heatmap, involvements, minutes_on_pitch, smooth_path

FPS = 5.0


def path(tid: str, xs, ys, frames=None, side="home", coverage=1.0) -> PlayerPath:
    f = np.array(frames if frames is not None else range(len(xs)), dtype=int)
    return PlayerPath(tid, side, f, np.column_stack([xs, ys]).astype(float), coverage)


def test_minutes_fill_short_gaps_only():
    # 60 s seen continuously at 5 fps -> 1 minute.
    p = path("t1", np.zeros(300), np.zeros(300))
    assert minutes_on_pitch(p, FPS) == pytest.approx(1.0, abs=0.01)
    # A 2 s gap counts as on the pitch; a 30 s gap does not.
    short = path("t1", np.zeros(20), np.zeros(20), frames=list(range(10)) + list(range(20, 30)))
    long_ = path("t1", np.zeros(20), np.zeros(20), frames=list(range(10)) + list(range(160, 170)))
    assert minutes_on_pitch(short, FPS) == pytest.approx(30 / FPS / 60, abs=1e-6)
    assert minutes_on_pitch(long_, FPS) == pytest.approx(20 / FPS / 60, abs=1e-6)


def test_a_tracking_jump_is_never_a_top_speed_or_a_sprint():
    # 6 m/s running for 3 s, then the track jumps 40 m in one frame (an identity swap or a pan
    # against a fixed calibration), then runs on at 6 m/s.
    xs = list(np.arange(15) * 6.0 / FPS) + list(40 + 15 * 6.0 / FPS + np.arange(15) * 6.0 / FPS)
    p = path("t1", xs, np.zeros(30))
    v = speeds(p, FPS)
    assert v.max() <= MAX_STEP_MPS
    assert v.max() == pytest.approx(6.0, abs=0.01)
    top = {m.metric: m.value for m in player_metrics(p, [], FPS)}
    assert top["top_speed_mps"] == pytest.approx(6.0, abs=0.01)
    assert top["distance_m"] == pytest.approx(6.0 * 28 / FPS, abs=0.1)  # the jump is no distance
    assert sprint_events(p, FPS, sprint_mps=7.0) == []


def test_heatmap_sums_to_one_thousand_and_clamps():
    p = path("t1", [1, 1, 59, 70], [1, 1, 39, -5])
    hm = heatmap(p, 60, 40, 3, 2)
    assert hm.cols == 3 and hm.rows == 2 and len(hm.cells) == 6
    assert sum(hm.cells) == 1000
    assert hm.cells[0] == 500  # two of four in the first cell
    assert hm.cells[2] == 250 and hm.cells[5] == 250  # off-pitch clamps to the edge
    assert sum(heatmap(path("t2", [], []), 60, 40, 3, 2).cells) == 0


def test_involvements_count_spells_not_frames():
    a = path("t1", [10, 10, 10, 10, 30, 30], [10] * 6)
    b = path("t2", [30, 30, 30, 30, 10, 10], [10] * 6)
    ball = BallPath(np.arange(6), np.array([[10, 10], [10, 10], [10, 10], [30, 10], [30, 10], [30, 10]], dtype=float))
    got = involvements([a, b], ball, 1.5)
    assert got == {"t1": 2, "t2": 1}


def test_sprint_threshold_comes_from_the_spec():
    # 6 m/s for 3 s: a sprint at 5.5, not at 7.0 (the sport's threshold decides).
    xs = np.concatenate([np.zeros(5), np.arange(1, 16) * 6.0 / FPS, np.full(5, 18.0)])
    p = path("t1", xs, np.zeros(len(xs)))
    assert len(sprint_events(p, FPS, 5.5, 1.0)) == 1
    assert sprint_events(p, FPS, 7.0, 1.0) == []


def test_smoothing_removes_jitter_but_keeps_the_run():
    rng = np.random.default_rng(1)
    xs = np.linspace(0, 20, 50) + rng.normal(0, 0.4, 50)
    p = path("t1", xs, np.zeros(50))
    s = smooth_path(p, FPS)
    raw_len = np.abs(np.diff(p.xy[:, 0])).sum()
    smooth_len = np.abs(np.diff(s.xy[:, 0])).sum()
    assert smooth_len < raw_len
    assert smooth_len == pytest.approx(20, rel=0.15)


def test_calibration_homography_maps_marked_points():
    pts = [(0.1, 0.3, 0.0, 0.0), (0.9, 0.3, 105.0, 0.0), (1.0, 0.9, 105.0, 68.0), (0.0, 0.9, 0.0, 68.0)]
    h = homography_from_calibration(pts, 1920, 1080)
    got = apply_homography(h, np.array([[0.1 * 1920, 0.3 * 1080], [1920.0, 0.9 * 1080]]))
    assert got == pytest.approx(np.array([[0.0, 0.0], [105.0, 68.0]]), abs=1e-6)
    with pytest.raises(ValueError):
        homography_from_calibration(pts[:3], 1920, 1080)


def test_kit_colour_ignores_pitch_green_and_reads_only_the_torso():
    img = np.zeros((100, 100, 3), dtype=np.uint8)
    img[:, :] = (40, 140, 40)  # pitch
    img[20:60, 40:60] = (240, 240, 240)  # a white shirt
    img[0:18, 40:60] = (200, 160, 120)  # head area: never sampled
    box = (30.0, 10.0, 70.0, 90.0)
    assert kit_colour(img, box) == (240, 240, 240)
    v = torso_view(img, box)
    assert v is not None and v.base is not None  # a view, not a copy
    assert kit_colour(img, (1.0, 1.0, 2.0, 2.0)) is None


def test_two_kits_any_colours():
    pts = np.array([[245, 245, 245], [240, 238, 236], [20, 30, 70], [25, 35, 80], [250, 250, 250]], dtype=float)
    labels = kmeans2_farthest(pts)
    assert labels[0] == labels[1] == labels[4]
    assert labels[2] == labels[3] != labels[0]


def test_shirt_number_parsing():
    assert parse_number("14", 0.9) == (14, 0.9)
    assert parse_number(" 7 ", 1.4) == (7, 1.0)
    assert parse_number("147", 0.9) == (None, 0.0)
    assert parse_number("A4", 0.9) == (None, 0.0)
    assert parse_number("9", 0.8, allowed={4, 10}) == (None, 0.0)
    det = Detection("player", 0.9, (1.0, 2.0, 3.0, 4.0))
    r = PrecomputedReader({(5, (1.0, 2.0, 3.0, 4.0)): (10, 0.8)})
    assert r.read(Frame(5, 1000, 10, 10), det) == (10, 0.8)
    assert r.read(Frame(6, 1200, 10, 10), det) == (None, 0.0)


def test_goalkeepers_join_the_team_defending_their_half():
    def track(role, side):
        return IdentifiedTrack([], side, role, None, 0.0)

    home = track("player", "home")
    away = track("player", "away")
    gk_left = track("goalkeeper", "unknown")
    gk_right = track("goalkeeper", "unknown")
    xs = {id(home): 30.0, id(away): 70.0, id(gk_left): 3.0, id(gk_right): 101.0}
    _assign_goalkeepers([home, away, gk_left, gk_right], lambda t: np.array([[xs[id(t)], 30.0]]), 105.0)
    assert gk_left.team_side == "home" and gk_right.team_side == "away"


def test_our_side_keeps_only_the_consented_numbers_and_none_when_nobody_consented():
    """The service lists only its consented players' numbers (V3): any other number of ours is
    dropped; an empty list drops every number of ours; the opponents are left to the service."""

    def tracks():
        return [
            IdentifiedTrack([], "home", "player", 4, 0.9),
            IdentifiedTrack([], "home", "player", 1, 0.8),
            IdentifiedTrack([], "away", "player", 7, 0.9),
        ]

    some = tracks()
    keep_squad_numbers(some, [3, 4, 5], "home")
    assert [(t.shirt_number, t.shirt_number_confidence) for t in some] == [(4, 0.9), (None, 0.0), (7, 0.9)]

    none = tracks()
    keep_squad_numbers(none, [], "home")
    assert [t.shirt_number for t in none] == [None, None, 7]
    assert none[0].shirt_number_confidence == 0.0

    # No list at all (the scripted fake's spec), or no side: left as read.
    unlisted = tracks()
    keep_squad_numbers(unlisted, None, "home")
    assert [t.shirt_number for t in unlisted] == [4, 1, 7]
    sideless = tracks()
    keep_squad_numbers(sideless, [], None)
    assert [t.shirt_number for t in sideless] == [4, 1, 7]


def test_rfdetr_spec_needs_a_staged_video_and_takes_the_sport_thresholds():
    spec = {
        "jobId": "vjb_x",
        "objectKey": "k",
        "analysisFps": 5,
        "pitch": {"lengthM": 105, "widthM": 68},
        "detector": "rf-detr",
        "speeds": {"highSpeedMps": 5.5, "sprintMps": 7.0, "sprintMinS": 1.0, "involvementRadiusM": 1.5},
        "squadNumbers": [1, 4, 10],
        "ourSide": "home",
        "calibration": {
            "points": [
                {"u": 0.1, "v": 0.3, "xM": 0, "yM": 0},
                {"u": 0.9, "v": 0.3, "xM": 105, "yM": 0},
                {"u": 1.0, "v": 0.9, "xM": 105, "yM": 68},
                {"u": 0.0, "v": 0.9, "xM": 0, "yM": 68},
            ]
        },
    }
    parsed = JobSpec.model_validate(spec)
    assert parsed.speeds.sprint_mps == 7.0 and parsed.calibration is not None
    with pytest.raises(NotConfigured):
        run_job(spec)  # no videoPath
    with pytest.raises(Exception):
        JobSpec.model_validate({**spec, "squad": [{"athleteId": "ath_x", "number": 4}]})
    assert UNCALIBRATED_CONFIDENCE < 0.7  # uncalibrated numbers never reach a family


def test_run_report_is_numbers_only():
    r = RunReport(device="cpu", frames=50, analysis_fps=5, duration_s=10, wall_s=20, detect_s=15)
    d = r.as_dict()
    assert d["framesPerSecond"] == 2.5 and d["secondsPerVideoSecond"] == 2.0
    assert set(d) >= {"device", "detections", "tracking", "calibrated"}


def test_class_names_from_the_checkpoint():
    from types import SimpleNamespace

    from worker.detectors.rfdetr import CLASSES, DATASET_CLASS, class_names_of

    five = {"model": {"class_embed.bias": SimpleNamespace(shape=(5,))}, "args": {"class_names": None}}
    assert class_names_of(five) == [DATASET_CLASS, *CLASSES]
    four = {"model": {"class_embed.bias": SimpleNamespace(shape=(4,))}, "args": {}}
    assert class_names_of(four) == list(CLASSES)
    named = {"model": {}, "args": SimpleNamespace(class_names=["ball", "player"])}
    assert class_names_of(named) == ["ball", "player"]
