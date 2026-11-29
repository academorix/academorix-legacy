"""The in-region evaluation design (ACA-850): footage gate, manifest, family bar, numbers-only report.

Synthetic data only: hand-made labels, a few bytes standing in for a clip, a fake predictor. No
model, no video, no footage of anyone.
"""

from __future__ import annotations

import hashlib
import inspect
import json
import os

import pytest

from worker.detectors.weights import DEFAULT_WEIGHTS_KEY, REGISTER, RFDETR_SMALL_FOOTBALL_V2, DetectorWeights
from worker.evaluation import doha_job as J
from worker.evaluation import footage_gate as G
from worker.evaluation import predict as P
from worker.evaluation.compare import compare
from worker.evaluation.family_bar import FAMILY_BAR, family_bar, label_agreement
from worker.evaluation.sets import (
    Box,
    EvalFileError,
    Predictions,
    parse_eval_set,
    parse_predictions,
    predictions_to_dict,
)

LOW = {"ball": 0.0, "goalkeeper": 0.0, "player": 0.0, "referee": 0.0}
V3 = DetectorWeights(
    key="rfdetr-small-football-v3",
    variant="small",
    object_key="models/rfdetr-small-football-v3/weights.pt",
    local_file="weights.pt",
    source_url="test record only",
    licence="test record only",
    trained_on="nothing: a test record standing in for a future v3",
    sha256="0" * 64,
    label_space="football",
    class_map={"player": "player", "ball": "ball"},
    thresholds={"player": 0.3, "ball": 0.2},
    shipped=False,
)
TEST_REGISTER = {**REGISTER, V3.key: V3}


def b(cls, x, track=None, shirt=None, score=None, w=10):
    out = {"cls": cls, "box": [x, 0, x + w, 20]}
    if track is not None:
        out["track"] = track
    if shirt is not None:
        out["shirt"] = shirt
    if score is not None:
        out["score"] = score
    return out


# --- the footage gate -------------------------------------------------------------------------------


@pytest.mark.parametrize("word", ["consented_clip", "academy_clip", " Consented_Clip ", "academy"])
def test_academy_footage_is_refused_in_every_spelling(word):
    with pytest.raises(G.AcademyFootageRefused):
        G.check_source(word)
    with pytest.raises(G.AcademyFootageRefused):
        G.check_source(word, in_region=True)


def test_nothing_in_the_environment_opens_academy_footage(monkeypatch):
    for k in ("ACADEMORIX_ALLOW_ACADEMY_EVAL", "ACADEMY_EVAL_CONSENT_PURPOSE", "VIDEO_EVAL_DPIA_SIGNED"):
        monkeypatch.setenv(k, "1")
    with pytest.raises(G.AcademyFootageRefused):
        G.check_source("consented_clip")
    # No consent purpose and no DPIA row exist; the gate takes no argument that could stand in for one.
    assert G.ACADEMY_EVAL_CONSENT_PURPOSE is None and G.ACADEMY_EVAL_DPIA_ROW is None
    assert list(inspect.signature(G.check_source).parameters) == ["source", "in_region"]


def test_in_region_reads_synthetic_and_licensed_adult_only():
    assert G.check_source("synthetic", in_region=True) == "synthetic"
    assert G.check_source("licensed_adult", in_region=True) == "licensed_adult"
    with pytest.raises(G.FootageRefused) as e:
        G.check_source("supplier_test", in_region=True)
    assert not isinstance(e.value, G.AcademyFootageRefused)
    assert G.check_source("supplier_test") == "supplier_test"
    for bad in ("", None, "phone", 3):
        with pytest.raises(G.FootageRefused):
            G.check_source(bad)


def test_predict_refuses_academy_footage_before_reading_anything(tmp_path):
    out = tmp_path / "p.json"
    args = ["--model", "coco", "--weights", str(tmp_path / "none.pth"), "--video", str(tmp_path / "none.mp4"),
            "--set-id", "s", "--out", str(out)]
    with pytest.raises(G.AcademyFootageRefused):
        P.cli([*args, "--source", "consented_clip"])
    assert not out.exists()
    # The source is required.
    with pytest.raises(SystemExit):
        P.cli(args)
    # The functions refuse it too, before importing the model or opening the file.
    with pytest.raises(G.AcademyFootageRefused):
        P.predict_video("coco", "w", "v.mp4", "s", 1.0, 0.05, source="consented_clip")
    with pytest.raises(G.AcademyFootageRefused):
        P.predict_images("coco", "w", str(tmp_path), "s", 0.05, source="consented_clip")


def test_shirt_confidence_follows_the_identity_stage():
    from collections import Counter

    votes = {1: Counter({7: 1.8, 1: 0.2}), 2: Counter()}
    confs = {1: [0.9, 0.9, 0.2]}
    c = P.shirt_confidence(votes, confs)
    # share 1.8 / 2.0 = 0.9, mean read confidence 2.0 / 3.
    assert c == {1: pytest.approx(0.9 * (2.0 / 3))}


# --- files -----------------------------------------------------------------------------------------


def test_new_set_kinds_and_track_confidence_round_trip():
    for kind in ("synthetic", "licensed_adult"):
        assert parse_eval_set({"version": "1", "setId": "c", "kind": kind, "frames": []}).kind == kind
    raw = {"version": "1", "model": "m", "setId": "c", "frames": [], "tracks": {"3": {"shirt": 10, "confidence": 0.82}}}
    p = parse_predictions(raw)
    assert p.track_shirts == {3: 10} and p.track_confidence == {3: 0.82}
    assert predictions_to_dict(p)["tracks"] == {"3": {"shirt": 10, "confidence": 0.82}}
    with pytest.raises(EvalFileError):
        parse_predictions({**raw, "tracks": {"3": {"shirt": 10, "confidence": 1.5}}})


def test_compare_takes_the_generic_weights_as_the_default():
    gt = parse_eval_set({"version": "1", "setId": "c", "kind": "synthetic", "frames": [{"frame": "0", "boxes": [b("player", 0)]}]})
    p = {m: parse_predictions({"version": "1", "model": m, "setId": "c", "frames": [{"frame": "0", "boxes": [b("player", 0, score=0.9)]}]})
         for m in (DEFAULT_WEIGHTS_KEY, V3.key)}
    r = compare({"c": gt}, {(m, "c"): v for m, v in p.items()}, default=DEFAULT_WEIGHTS_KEY)
    (v,) = r["verdicts"]
    assert (v["default"], v["challenger"]) == (DEFAULT_WEIGHTS_KEY, V3.key)
    # Synthetic footage never moves a default: only consented clips do, and none are read.
    assert v["call"] == "keep" and "not measured" in v["reason"]


# --- family bar and label agreement --------------------------------------------------------------


def _bar_case():
    gt_frames, p_frames = [], []
    for i in range(10):
        gt_frames.append({"frame": str(i), "boxes": [
            b("player", 0, track=1, shirt=7),
            b("player", 100, track=2),
            b("goalkeeper", 200, track=3, shirt=9),
            b("player", 300, track=4, shirt=4),
            b("player", 400, track=5, shirt=11),
        ]})
        boxes = [b("player", 200, track=30, score=0.9), b("player", 300, track=40, score=0.9),
                 b("player", 400, track=50, score=0.9)]
        if i < 8:
            boxes.append(b("player", 0, track=10, score=0.9))  # covers 8 of 10: at the bar
        if i < 5:
            boxes.append(b("player", 100, track=20, score=0.9))  # covers 5 of 10: below it
        p_frames.append({"frame": str(i), "boxes": boxes})
    gt = parse_eval_set({"version": "1", "setId": "c", "kind": "synthetic", "frames": gt_frames})
    tracks = {
        "10": {"shirt": 7, "confidence": 0.9},   # right, at the bar
        "30": {"shirt": 6, "confidence": 0.8},   # wrong, at the bar: reported on its own
        "40": {"shirt": 4, "confidence": 0.5},   # right but below the bar: neither
        "50": {"shirt": 12},                     # wrong, no confidence: counted, never hidden
    }
    p = parse_predictions({"version": "1", "model": "m", "setId": "c", "frames": p_frames, "tracks": tracks})
    return gt, p


def test_family_bar_counts_coverage_and_wrong_numbers_at_the_bar():
    gt, p = _bar_case()
    fb = family_bar(gt, p, LOW)
    assert fb is not None
    assert fb.labelled_tracks == 5
    assert fb.at_bar == 4  # tracks 1, 3, 4, 5; track 2 is covered half the time
    d = fb.as_dict()
    assert d["shareAtBar"] == 0.8
    assert d["shirtNumbersAtBar"] == {"labelled": 4, "correct": 1, "wrong": 2}


def test_family_bar_is_the_workers_bar_and_needs_tracks():
    from worker.schema import FAMILY_CONFIDENCE

    assert FAMILY_BAR == FAMILY_CONFIDENCE
    gt = parse_eval_set({"version": "1", "setId": "c", "kind": "synthetic", "frames": [{"frame": "0", "boxes": [b("player", 0)]}]})
    assert family_bar(gt, Predictions(model="m", set_id="c", frames={}), LOW) is None


def test_label_agreement_on_the_double_labelled_frames():
    primary = parse_eval_set({"version": "1", "setId": "c", "kind": "synthetic", "frames": [
        {"frame": "0", "boxes": [b("player", 0, shirt=7), b("ball", 50, w=4)]},
        {"frame": "1", "boxes": [b("player", 0, shirt=7)]},
        {"frame": "2", "boxes": [b("player", 0)]},
    ]})
    second = parse_eval_set({"version": "1", "setId": "c", "kind": "synthetic", "frames": [
        {"frame": "0", "boxes": [b("player", 1, shirt=7)]},
        {"frame": "1", "boxes": [b("player", 0, shirt=1), b("player", 200)]},
    ]})
    a = label_agreement(primary, second)
    assert a["frames"] == 2 and a["framesMissingInPrimary"] == 0
    # player: tp 2, fp 1 (the second's extra box), fn 0 -> 4 / 5; ball: missed by the second.
    assert a["f1"]["player"] == 0.8 and a["f1"]["ball"] == 0.0
    assert a["shirtNumbers"] == {"compared": 2, "agreed": 1, "agreement": 0.5}


# --- the manifest -----------------------------------------------------------------------------------


def manifest(**over):
    m = {
        "version": "1",
        "runId": "eval-test-1",
        "region": "me-central1",
        "bucket": "academorix-prod-vision-eval",
        "fps": 1,
        "models": [{"weightsKey": DEFAULT_WEIGHTS_KEY}],
        "clips": [
            {"clipId": "clip-001", "source": "synthetic", "video": "clips/clip-001.mp4",
             "labels": "labels/clip-001.json", "durationS": 90},
            {"clipId": "clip-002", "source": "licensed_adult", "video": "clips/clip-002.mp4",
             "labels": "labels/clip-002.coco.json", "secondLabels": "labels/clip-002.second.json",
             "licence": "licences/clip-002.txt", "durationS": 60},
        ],
    }
    m.update(over)
    return m


def test_a_good_manifest():
    m = J.parse_manifest(manifest())
    assert m.run_id == "eval-test-1" and [r.key for r in m.models] == [DEFAULT_WEIGHTS_KEY]
    assert [c.source for c in m.clips] == ["synthetic", "licensed_adult"]


def test_academy_clip_is_refused_first_even_in_a_bad_manifest():
    clips = [{"clipId": "clip-009", "source": "consented_clip", "video": "clips/x.mp4", "labels": "labels/x.json", "durationS": 90}]
    with pytest.raises(G.AcademyFootageRefused):
        J.parse_manifest(manifest(clips=clips))
    with pytest.raises(G.AcademyFootageRefused):
        J.parse_manifest(manifest(clips=clips, region="europe-west1", bucket="x"))


@pytest.mark.parametrize(
    "over",
    [
        {"region": "europe-west1"},
        {"region": "me-central2"},
        {"bucket": "academorix-prod-vision-video"},
        {"fps": 5},
        {"runId": "Eval Run"},
        {"models": []},
        {"models": [{"weightsKey": V3.key}]},
        {"models": [{"weightsKey": DEFAULT_WEIGHTS_KEY}, {"weightsKey": DEFAULT_WEIGHTS_KEY}]},
        {"models": [{"weightsKey": DEFAULT_WEIGHTS_KEY}, {"weightsKey": "nope"}]},
        {"clips": []},
        {"extra": 1},
    ],
)
def test_manifest_refusals(over):
    with pytest.raises(J.ManifestError):
        J.parse_manifest(manifest(**over), register=TEST_REGISTER)


@pytest.mark.parametrize(
    "clip_over",
    [
        {"durationS": 91},
        {"durationS": 0},
        {"video": "clips/../secret.mp4"},
        {"video": "raw/clip.mp4"},
        {"labels": "/labels/x.json"},
        {"clipId": "Ali's clip"},
        {"name": "A child"},
        {"source": "supplier_test"},
        {"note": "free text"},
    ],
)
def test_clip_refusals(clip_over):
    m = manifest()
    m["clips"][0] = {**m["clips"][0], **clip_over}
    with pytest.raises((J.ManifestError, G.FootageRefused)):
        J.parse_manifest(m)


def test_licensed_adult_clips_name_their_licence():
    m = manifest()
    del m["clips"][1]["licence"]
    with pytest.raises(J.ManifestError):
        J.parse_manifest(m)


def test_candidates_and_the_never_shipped_fine_tune():
    two = manifest(models=[{"weightsKey": DEFAULT_WEIGHTS_KEY}, {"weightsKey": V3.key}])
    # A v3 is compared only once it is a named candidate (an empty set today).
    assert J.IN_REGION_CANDIDATES == frozenset()
    with pytest.raises(J.ManifestError):
        J.parse_manifest(two, register=TEST_REGISTER)
    m = J.parse_manifest(two, candidates=frozenset({V3.key}), register=TEST_REGISTER)
    assert [r.key for r in m.models] == [DEFAULT_WEIGHTS_KEY, V3.key]
    # The football v2 is never loaded in the region, even when named a candidate.
    v2 = manifest(models=[{"weightsKey": DEFAULT_WEIGHTS_KEY}, {"weightsKey": RFDETR_SMALL_FOOTBALL_V2.key}])
    with pytest.raises(J.ManifestError):
        J.parse_manifest(v2, candidates=frozenset({RFDETR_SMALL_FOOTBALL_V2.key}))


# --- labels from the labelling tool ---------------------------------------------------------------

CLIP = J.Clip(clip_id="clip-002", source="licensed_adult", video="clips/clip-002.mp4", labels="labels/x", duration_s=60)


def coco_labels(**over):
    c = {
        "info": {"description": "export"},
        "images": [{"id": 1, "file_name": "frame_000000.PNG"}, {"id": 2, "file_name": "frame_000001.PNG"}],
        "categories": [{"id": 1, "name": "Player"}, {"id": 2, "name": "ball"}],
        "annotations": [
            {"image_id": 1, "category_id": 1, "bbox": [0, 0, 10, 20], "attributes": {"track_id": 4, "shirt": "7", "occluded": False}},
            {"image_id": 2, "category_id": 1, "bbox": [2, 0, 10, 20], "attributes": {"track_id": 4, "shirt": ""}},
            {"image_id": 2, "category_id": 2, "bbox": [50, 50, 4, 4]},
        ],
    }
    c.update(over)
    return c


def test_labels_from_the_tools_coco_export():
    s = J.labels_from_coco(coco_labels(), CLIP)
    assert s.kind == "licensed_adult" and s.set_id == "clip-002"
    assert [(x.cls, x.track, x.shirt) for x in s.frames["0"]] == [("player", 4, 7)]
    assert [(x.cls, x.track, x.shirt) for x in s.frames["1"]] == [("player", 4, None), ("ball", None, None)]


@pytest.mark.parametrize(
    "over",
    [
        {"categories": [{"id": 1, "name": "coach"}, {"id": 2, "name": "ball"}]},
        {"images": [{"id": 1, "file_name": "frame.PNG"}, {"id": 2, "file_name": "frame_000001.PNG"}]},
        {"annotations": [{"image_id": 1, "category_id": 1, "bbox": [0, 0, 1, 1], "attributes": {"note": "Ali"}}]},
        {"annotations": [{"image_id": 1, "category_id": 1, "bbox": [0, 0, 1, 1], "attributes": {"shirt": "100"}}]},
        {"annotations": [{"image_id": 1, "category_id": 1, "bbox": [0, 0, 1, 1], "attributes": {"track_id": "x"}}]},
        {"annotations": [{"image_id": 1, "category_id": 1, "bbox": [0, 0, 1, 1], "name": "A child"}]},
    ],
)
def test_label_refusals(over):
    with pytest.raises(J.ManifestError):
        J.labels_from_coco(coco_labels(**over), CLIP)


def test_labels_must_be_the_clips_own():
    other = {"version": "1", "setId": "clip-001", "kind": "licensed_adult", "frames": []}
    with pytest.raises(J.ManifestError):
        J.load_labels(other, CLIP)
    wrong_kind = {"version": "1", "setId": "clip-002", "kind": "synthetic", "frames": []}
    with pytest.raises(J.ManifestError):
        J.load_labels(wrong_kind, CLIP)
    academy = {"version": "1", "setId": "clip-002", "kind": "consented_clip", "frames": []}
    with pytest.raises(G.AcademyFootageRefused):
        J.load_labels(academy, CLIP)


# --- the numbers-only report ------------------------------------------------------------------------


@pytest.mark.parametrize(
    "bad",
    [
        {"frames": [[0, 0, 10, 20]]},
        {"box": [1, 2, 3, 4]},
        {"note": "Ali, number 7"},
        {"model": "clips/clip-001.mp4"},
        {"reason": "two\nlines"},
        {"a key with spaces": 1},
        {"x": b"bytes"},
    ],
)
def test_numbers_only_refusals(bad):
    with pytest.raises(J.ManifestError):
        J.assert_numbers_only(bad)


def test_numbers_only_accepts_the_shape_of_a_report():
    J.assert_numbers_only({"models": {"m": [{"model": "m", "setId": "clip-001", "operating": {"player": {"tp": 1, "precision": None}}}]},
                           "verdicts": [{"call": "keep", "checks": {"x": True}}], "sweep": {"0.10": {}}})


# --- the job end to end, on a folder standing in for the bucket ----------------------------------


class Recorder:
    def __init__(self, store):
        self.store, self.reads, self.copies, self.writes = store, [], [], []

    def read_json(self, key):
        self.reads.append(key)
        return self.store.read_json(key)

    def copy_to(self, key, dest):
        self.copies.append(key)
        self.store.copy_to(key, dest)

    def write_report(self, key, data):
        self.writes.append(key)
        self.store.write_report(key, data)


def _bucket(tmp_path, man):
    root = tmp_path / "eval"
    for d in ("manifests", "clips", "labels", "licences"):
        (root / d).mkdir(parents=True)
    (root / "manifests" / "run.json").write_text(json.dumps(man))
    for c in man["clips"]:
        (root / c["video"]).write_bytes(b"synthetic stand-in bytes, not a video")
    (root / "licences" / "clip-002.txt").write_text("CC BY 4.0 (test)")
    frames = [{"frame": str(i), "boxes": [b("player", 0, track=1, shirt=7), b("ball", 50, w=4)]} for i in range(3)]
    (root / "labels" / "clip-001.json").write_text(json.dumps({"version": "1", "setId": "clip-001", "kind": "synthetic", "frames": frames}))
    (root / "labels" / "clip-002.coco.json").write_text(json.dumps(coco_labels()))
    (root / "labels" / "clip-002.second.json").write_text(json.dumps(
        {"version": "1", "setId": "clip-002", "kind": "licensed_adult", "frames": [{"frame": "0", "boxes": [b("player", 0, shirt=7)]}]}))
    return root


def fake_predictor(store_root, calls):
    def predict(rec, weights, video, clip_id, fps, source):
        # The clip is a local copy in the work dir while it is predicted.
        assert os.path.isfile(video) and os.path.dirname(video) != str(store_root)
        calls.append((rec.key, clip_id, fps, source))
        gt = J.load_labels(json.loads((store_root / "labels" / ("clip-001.json" if clip_id == "clip-001" else "clip-002.coco.json")).read_text()),
                           J.Clip(clip_id=clip_id, source=source, video="clips/x.mp4", labels="labels/x", duration_s=1))
        keep = (lambda i: True) if rec.key == DEFAULT_WEIGHTS_KEY else (lambda i: i % 2 == 0)
        frames = {k: [Box(cls=x.cls, box=x.box, score=0.95, track=(x.track or 0) + 100 if x.track is not None else None)
                      for x in boxes] for i, (k, boxes) in enumerate(gt.frames.items()) if keep(i)}
        return Predictions(model="anything", set_id=clip_id, frames=frames, track_shirts={101: 7, 104: 7},
                           track_confidence={101: 0.9, 104: 0.9})
    return predict


def test_the_job_compares_every_model_on_every_clip_and_writes_numbers_only(tmp_path):
    man = manifest(models=[{"weightsKey": DEFAULT_WEIGHTS_KEY}, {"weightsKey": V3.key}])
    root = _bucket(tmp_path, man)
    store = Recorder(J.LocalDirStore(str(root)))
    calls, verified = [], []
    work = tmp_path / "work"
    rep = J.run("manifests/run.json", store, models_root="/models", workdir=str(work),
                predictor=fake_predictor(root, calls), verifier=lambda p, r: verified.append((p, r.key)),
                candidates=frozenset({V3.key}), register=TEST_REGISTER)
    # Every model on the same clips, the generic first; each weights file checked before any clip.
    assert sorted((k, c) for k, c, _, _ in calls) == sorted((m, c) for m in (DEFAULT_WEIGHTS_KEY, V3.key) for c in ("clip-001", "clip-002"))
    assert {fps for _, _, fps, _ in calls} == {1.0}
    assert [k for _, k in verified] == [DEFAULT_WEIGHTS_KEY, V3.key]
    assert verified[0][0] == os.path.join("/models", REGISTER[DEFAULT_WEIGHTS_KEY].object_key)
    # Only the two report objects are written; no local copy survives.
    assert store.writes == ["reports/eval-test-1.json", "reports/eval-test-1.md"]
    assert os.listdir(work) == []
    on_disk = json.loads((root / "reports" / "eval-test-1.json").read_text())
    assert on_disk == json.loads(json.dumps(rep))
    J.assert_numbers_only(on_disk)
    (v,) = rep["verdicts"]
    assert (v["default"], v["challenger"], v["call"]) == (DEFAULT_WEIGHTS_KEY, V3.key, "keep")
    assert rep["models"][DEFAULT_WEIGHTS_KEY][0]["operating"]["player"]["recall"] == 1.0
    assert rep["familyBar"][DEFAULT_WEIGHTS_KEY]["clip-001"]["atBar"] == 1
    assert rep["labelAgreement"]["clip-002"]["frames"] == 1
    assert rep["samplePlan"] == {"clips": 2, "labelledFrames": 5, "plannedClips": 20, "plannedFrames": 1800,
                                 "minFrames": 1500, "met": False}
    assert rep["run"]["region"] == "me-central1"
    md = (root / "reports" / "eval-test-1.md").read_text()
    assert "Family bar" in md and "underpowered" in md
    # A report is never overwritten.
    with pytest.raises(FileExistsError):
        J.run("manifests/run.json", J.LocalDirStore(str(root)), models_root="/models", workdir=str(work),
              predictor=fake_predictor(root, []), verifier=lambda p, r: None,
              candidates=frozenset({V3.key}), register=TEST_REGISTER)


def test_the_job_refuses_academy_footage_before_touching_a_clip(tmp_path):
    man = manifest()
    root = _bucket(tmp_path, man)
    man["clips"][0]["source"] = "consented_clip"
    (root / "manifests" / "run.json").write_text(json.dumps(man))
    store = Recorder(J.LocalDirStore(str(root)))
    with pytest.raises(G.AcademyFootageRefused):
        J.run("manifests/run.json", store, models_root="/models", workdir=str(tmp_path / "w"),
              predictor=lambda *a: pytest.fail("no prediction"), verifier=lambda p, r: pytest.fail("no weights"))
    assert store.reads == ["manifests/run.json"] and store.copies == [] and store.writes == []


def test_a_failed_prediction_leaves_no_copy(tmp_path):
    man = manifest()
    root = _bucket(tmp_path, man)
    work = tmp_path / "w"

    def boom(*a):
        raise RuntimeError("model failed")

    with pytest.raises(RuntimeError):
        J.run("manifests/run.json", J.LocalDirStore(str(root)), models_root="/m", workdir=str(work),
              predictor=boom, verifier=lambda p, r: None)
    assert os.listdir(work) == []
    assert not (root / "reports").exists()


def test_the_store_stays_in_the_bucket_and_writes_reports_only(tmp_path):
    s = J.LocalDirStore(str(tmp_path))
    for key in ("../x.json", "clips/../../x", "/etc/passwd"):
        with pytest.raises(J.ManifestError):
            s.read_json(key)
    with pytest.raises(J.ManifestError):
        s.write_report("labels/x.json", b"{}")
    with pytest.raises(J.ManifestError):
        s.write_report("clips/x.mp4", b"")


def test_the_real_verifier_checks_the_registers_sha256(tmp_path):
    from worker.detectors.rfdetr import WeightsRefused

    f = tmp_path / "w.pt"
    f.write_bytes(b"synthetic weights")
    good = DetectorWeights(**{**{k: getattr(V3, k) for k in ("key", "variant", "object_key", "local_file", "source_url",
                                                             "licence", "trained_on", "label_space", "class_map",
                                                             "thresholds", "shipped")},
                              "sha256": hashlib.sha256(b"synthetic weights").hexdigest()})
    J.real_verifier(str(f), good)
    with pytest.raises(WeightsRefused):
        J.real_verifier(str(f), V3)
    with pytest.raises(WeightsRefused):
        J.real_verifier(str(tmp_path / "missing.pt"), good)
