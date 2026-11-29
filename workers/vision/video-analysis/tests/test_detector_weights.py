"""The detector weights register (worker/detectors/weights.py, ADR 0073).

Checks: the default is the generic RF-DETR Small COCO record (Apache-2.0, source URL, SHA-256);
the football fine-tune is never a default and is refused unless a local evaluation names it; COCO
``person`` becomes a player and ``sports ball`` the ball, everything else is dropped, and no
referee or goalkeeper ever comes out (what degrades: see the module docstring); the file's SHA-256
is checked before anything loads it. No torch, no weights file, no frame of anyone: synthetic
arrays and a temporary file of fake bytes only.
"""

from __future__ import annotations

import hashlib
import re
from dataclasses import replace

import numpy as np
import pytest

from worker.detectors import weights as W
from worker.detectors.rfdetr import WeightsRefused, to_detections, verify_digest
from worker.real import _assign_goalkeepers
from worker.stages.identity import IdentifiedTrack, identify, kmeans2_farthest
from worker.stages.track import Observation, RawTrack
from worker.detectors.base import Detection, DetectionClass, Frame


def test_the_default_is_the_generic_coco_record():
    rec = W.weights_record()
    assert rec is W.RFDETR_SMALL_COCO and W.DEFAULT_WEIGHTS_KEY == "rfdetr-small-coco"
    assert rec.shipped and rec.licence == "Apache-2.0" and rec.label_space == "coco"
    assert rec.variant == "small"
    assert rec.source_url == "https://repo.roboflow.com/rfdetr/small_coco/checkpoint_best_regular.pth"
    assert re.fullmatch(r"[0-9a-f]{64}", rec.sha256 or "")
    assert rec.object_key == "models/rfdetr-small-coco/rf-detr-small.pth"
    # An empty or missing setting is the default; the environment can name it too.
    assert W.weights_record("") is rec and W.weights_record("  ") is rec
    assert W.configured_record({}) is rec
    assert W.configured_record({W.WEIGHTS_KEY_ENV: "rfdetr-small-coco"}) is rec


def test_the_football_fine_tune_is_never_a_default_and_never_ships():
    v2 = W.RFDETR_SMALL_FOOTBALL_V2
    assert not v2.shipped and W.DEFAULT_WEIGHTS_KEY != v2.key
    assert [r.key for r in W.REGISTER.values() if r.shipped] == ["rfdetr-small-coco"]
    with pytest.raises(W.WeightsNotShipped):
        W.weights_record(v2.key)
    with pytest.raises(W.WeightsNotShipped):
        W.configured_record({W.WEIGHTS_KEY_ENV: v2.key})
    # A local comparison may name it (evaluation/predict.py); nothing else passes allow_unshipped.
    assert W.weights_record(v2.key, allow_unshipped=True) is v2
    with pytest.raises(W.UnknownWeights):
        W.weights_record("rfdetr-small-football-v1", allow_unshipped=True)


def test_coco_classes_map_to_player_and_ball_only():
    rec = W.RFDETR_SMALL_COCO
    assert dict(rec.class_map) == {"person": "player", "sports ball": "ball"}
    assert rec.classes == frozenset({"player", "ball"})
    # RF-DETR's pretrained checkpoints predict sparse COCO ids: 1 person, 37 sports ball.
    assert rec.map_class(1) == "player" and rec.map_class(37) == "ball"
    for other in (0, 2, 3, 36, 38, 90, -1, 1000):  # background, bicycle, car, kite, bat, ...
        assert rec.map_class(other) is None
    # The football labels never leak into the COCO record.
    for c in ("goalkeeper", "referee"):
        assert c not in rec.classes and c not in rec.thresholds


def test_thresholds_take_overrides_only_for_classes_the_weights_produce():
    rec = W.RFDETR_SMALL_COCO
    assert W.thresholds_for(rec) == {"player": 0.40, "ball": 0.20}
    got = W.thresholds_for(rec, {"player": 0.5, "referee": 0.6, "goalkeeper": 0.1})
    assert got == {"player": 0.5, "ball": 0.20}
    # A record must have a threshold for every class it maps to.
    with pytest.raises(ValueError, match="no threshold"):
        replace(rec, thresholds={"player": 0.4})


def _frame() -> np.ndarray:
    px = np.zeros((200, 300, 3), dtype=np.uint8)
    px[:, :] = (40, 140, 40)  # pitch green
    px[40:160, 20:80] = (200, 30, 30)  # a red shirt
    px[40:160, 200:260] = (20, 20, 20)  # a black shirt (a referee, to the eye)
    return px


def test_model_output_becomes_players_and_a_ball_with_unmapped_labels_dropped():
    rec = W.RFDETR_SMALL_COCO
    th = W.thresholds_for(rec)
    boxes = [(20, 40, 80, 160), (200, 40, 260, 160), (120, 150, 126, 156), (0, 0, 50, 50), (20, 40, 80, 160)]
    scores = [0.9, 0.8, 0.25, 0.95, 0.30]
    ids = [1, 1, 37, 3, 1]  # person, person, sports ball, car (dropped), person below the cut
    dets = to_detections(rec, th, [], boxes, scores, ids, _frame())
    assert [d.cls for d in dets] == ["player", "player", "ball"]
    assert all(d.cls not in ("referee", "goalkeeper") for d in dets)
    # People carry a kit colour (the team split stays by kit colour); the ball never does.
    assert dets[0].kit_rgb is not None and dets[0].kit_rgb[0] > 150
    assert dets[1].kit_rgb is not None and max(dets[1].kit_rgb) < 60
    assert dets[2].kit_rgb is None


def test_the_football_record_still_maps_by_the_checkpoint_names():
    rec = W.RFDETR_SMALL_FOOTBALL_V2
    names = ["_dataset", "ball", "goalkeeper", "player", "referee"]
    assert [rec.map_class(i, names) for i in range(5)] == [None, "ball", "goalkeeper", "player", "referee"]
    assert rec.map_class(9, names) is None


def _track(key: int, kit: tuple[int, int, int], cls: DetectionClass = "player") -> RawTrack:
    t = RawTrack(key=key, cls=cls, kit_rgb=kit)
    for i in range(6):
        f = Frame(i, i * 200, 300, 200)
        t.observations.append(Observation(f, Detection(cls=cls, score=0.9, box=(0, 0, 10, 30), kit_rgb=kit)))
    return t


class _NoNumbers:
    def read(self, frame, detection):
        return None, 0.0


def test_what_degrades_a_referee_is_a_player_and_joins_a_team_by_kit():
    """With no referee class the referee's track is a player track: kit-colour clustering puts it on
    the nearer team (documented degradation; the coach's review and the 0.7 floor still hold)."""
    red = [_track(k, (210, 30, 30)) for k in range(1, 4)]
    blue = [_track(k, (30, 30, 210)) for k in range(4, 7)]
    referee = _track(7, (30, 20, 20))
    out = identify(
        [*red, *blue, referee], _NoNumbers(), home_kit=(210, 30, 30), min_frames=3, cluster=kmeans2_farthest
    )
    by_key = {t.raw[0].key: t for t in out}
    # With a referee class it would be its own side ("unknown"); here it is on a team.
    assert by_key[7].role == "player" and by_key[7].team_side in ("home", "away")
    assert by_key[7].shirt_number is None and by_key[7].shirt_number_confidence == 0.0
    assert {by_key[k].team_side for k in (1, 2, 3)} == {"home"}


def test_what_degrades_no_goalkeeper_role_so_the_half_rule_never_runs():
    """A goalkeeper is a player track: the 'joins the team defending their half' rule has nothing to
    act on and their side stays whatever the kit clustering gave."""
    home = IdentifiedTrack([], "home", "player", None, 0.0)
    away = IdentifiedTrack([], "away", "player", None, 0.0)
    keeper = IdentifiedTrack([], "away", "player", None, 0.0)  # in the left goal, clustered away
    xs = {id(home): 30.0, id(away): 70.0, id(keeper): 3.0}
    _assign_goalkeepers([home, away, keeper], lambda t: np.array([[xs[id(t)], 30.0]]), 105.0)
    assert keeper.team_side == "away" and keeper.role == "player"


def test_the_weights_file_is_checked_by_sha256_before_loading(tmp_path):
    f = tmp_path / "w.pth"
    f.write_bytes(b"fake-weights")
    rec = replace(W.RFDETR_SMALL_COCO, sha256=hashlib.sha256(b"fake-weights").hexdigest())
    verify_digest(str(f), rec)
    with pytest.raises(WeightsRefused, match="SHA-256 differs"):
        verify_digest(str(f), W.RFDETR_SMALL_COCO)
    with pytest.raises(WeightsRefused, match="not found"):
        verify_digest(str(tmp_path / "missing.pth"), rec)
    # No recorded hash fails closed.
    with pytest.raises(WeightsRefused, match="no SHA-256"):
        verify_digest(str(f), replace(rec, sha256=None))


def test_local_path_is_under_the_cache_never_the_repo():
    p = W.local_weights_path(W.RFDETR_SMALL_COCO, home="/home/dev")
    assert p == "/home/dev/.cache/academorix/video-models/rfdetr-small-coco/rf-detr-small.pth"
