"""The v1 / v2 evaluation harness (ACA-850): scoring on hand-made labels, no model, no video."""

from __future__ import annotations

import json

import pytest

from worker.evaluation.compare import cli, compare, markdown, verdict
from worker.evaluation.scoring import detection_counts, iou, score, tracking_score
from worker.evaluation.sets import (
    EvalFileError,
    category_counts,
    from_coco,
    parse_eval_set,
    parse_predictions,
)

ALL_LOW = {"ball": 0.0, "goalkeeper": 0.0, "player": 0.0, "referee": 0.0}


def gt_clip(frames):
    return parse_eval_set({"version": "1", "setId": "clip", "kind": "consented_clip", "frames": frames})


def preds(model, frames, tracks=None, set_id="clip"):
    return parse_predictions(
        {"version": "1", "model": model, "setId": set_id, "frames": frames, "tracks": tracks or {}}
    )


def b(cls, x, track=None, shirt=None, score=None, w=10):
    out = {"cls": cls, "box": [x, 0, x + w, 20]}
    if track is not None:
        out["track"] = track
    if shirt is not None:
        out["shirt"] = shirt
    if score is not None:
        out["score"] = score
    return out


def test_iou():
    assert iou((0, 0, 10, 10), (0, 0, 10, 10)) == 1.0
    assert iou((0, 0, 10, 10), (20, 20, 30, 30)) == 0.0
    assert iou((0, 0, 10, 10), (5, 0, 15, 10)) == pytest.approx(1 / 3)


def test_per_class_precision_recall_and_person_row():
    gt = gt_clip([{"frame": "0", "boxes": [b("player", 0), b("goalkeeper", 100), b("ball", 200, w=4)]}])
    p = preds("v1", [{"frame": "0", "boxes": [b("player", 1, score=0.9), b("player", 101, score=0.9), b("player", 400, score=0.9)]}])
    c = detection_counts(gt, p, ALL_LOW)
    assert (c["player"].tp, c["player"].fp, c["player"].fn) == (1, 2, 0)
    assert (c["goalkeeper"].tp, c["goalkeeper"].fn) == (0, 1)
    assert c["ball"].recall == 0.0
    # The goalkeeper called a player is still a person found; the far box is a false person.
    assert (c["person"].tp, c["person"].fp, c["person"].fn) == (2, 1, 0)


def test_operating_thresholds_cut_low_scores():
    gt = gt_clip([{"frame": "0", "boxes": [b("referee", 0)]}])
    p = preds("v1", [{"frame": "0", "boxes": [b("referee", 0, score=0.5)]}])
    rep = score(gt, p)  # referee threshold 0.60
    assert rep.operating["referee"].recall == 0.0
    assert rep.sweep[0.4]["referee"].recall == 1.0
    assert rep.best_f1()["referee"]["threshold"] <= 0.5


def test_id_switches_tracks_per_person_phantoms_and_shirts():
    frames_gt, frames_p = [], []
    for i in range(4):
        frames_gt.append({"frame": str(i), "boxes": [b("player", 0, track=1, shirt=7), b("player", 100, track=2, shirt=9)]})
        # Person 1 is tracked as 10 then 11 (one switch); person 2 stays 20; a phantom 30 at x=300.
        frames_p.append({"frame": str(i), "boxes": [
            b("player", 0, track=10 if i < 2 else 11, score=0.9),
            b("player", 100, track=20, score=0.9),
            b("player", 300, track=30, score=0.9),
        ]})
    gt = gt_clip(frames_gt)
    p = preds("v2", frames_p, tracks={"10": {"shirt": 7}, "20": {"shirt": 6}})
    t = tracking_score(gt, p, ALL_LOW)
    assert t is not None
    assert t.labelled_tracks == 2
    assert t.id_switches == 1
    assert t.tracks_per_person == 1.5
    assert t.phantom_tracks == 1
    # Track 1: dominant tracks 10 and 11 tie at 2 frames; 10 comes first and reads 7 (correct).
    # Track 2: 20 reads 6, labelled 9 (read but wrong).
    assert (t.shirt_labelled, t.shirt_read, t.shirt_correct) == (2, 2, 1)


def test_frames_are_ordered_numerically_for_switches():
    frames_gt = [{"frame": str(i), "boxes": [b("player", 0, track=1)]} for i in (10, 2, 1)]
    frames_p = [{"frame": str(i), "boxes": [b("player", 0, track=5 if i < 10 else 6, score=1)]} for i in (10, 2, 1)]
    t = tracking_score(gt_clip(frames_gt), preds("v1", frames_p), ALL_LOW)
    assert t.id_switches == 1


def test_no_tracking_without_labelled_tracks():
    gt = gt_clip([{"frame": "0", "boxes": [b("player", 0)]}])
    assert tracking_score(gt, preds("v1", []), ALL_LOW) is None


def test_files_refuse_person_fields_and_bad_boxes():
    with pytest.raises(EvalFileError):
        gt_clip([{"frame": "0", "boxes": [{"cls": "player", "box": [0, 0, 1, 1], "name": "A"}]}])
    with pytest.raises(EvalFileError):
        parse_predictions({"version": "1", "model": "v1", "athleteId": "ath_1", "frames": []})
    with pytest.raises(EvalFileError):
        gt_clip([{"frame": "0", "boxes": [{"cls": "coach", "box": [0, 0, 1, 1]}]}])
    with pytest.raises(EvalFileError):
        gt_clip([{"frame": "0", "boxes": [{"cls": "player", "box": [5, 0, 1, 1]}]}])


COCO = {
    "images": [{"id": 1, "file_name": "a.jpg"}, {"id": 2, "file_name": "b.jpg"}],
    "categories": [
        {"id": 0, "name": "football-players"},
        {"id": 1, "name": "ball"},
        {"id": 2, "name": "Player"},
        {"id": 3, "name": "This dataset was exported"},
    ],
    "annotations": [
        {"image_id": 1, "category_id": 2, "bbox": [0, 0, 10, 20]},
        {"image_id": 1, "category_id": 1, "bbox": [50, 50, 4, 4]},
        {"image_id": 2, "category_id": 3, "bbox": [0, 0, 10, 20]},
        {"image_id": 2, "category_id": 3, "bbox": [30, 0, 10, 20]},
    ],
}


def test_coco_import_counts_the_dropped_class_and_can_remap_it():
    s = from_coco(COCO)
    assert s.kind == "supplier_test"
    assert [x.cls for x in s.frames["a.jpg"]] == ["player", "ball"]
    assert s.frames["b.jpg"] == []
    assert s.unmapped == {"This dataset was exported": 2}
    r = from_coco(COCO, remap={"this dataset was exported": "player"})
    assert len(r.frames["b.jpg"]) == 2 and r.unmapped == {}
    assert category_counts(COCO) == {"Player": 1, "This dataset was exported": 2, "ball": 1, "football-players": 0}


def _clip_reports(p_v1, r_v1, p_v2, r_v2):
    """Pooled person precision / recall per model, built from 100 labels."""
    def make(model, prec, rec):
        tp = int(round(rec * 100))
        fp = int(round(tp / prec - tp)) if prec else 0
        gt = gt_clip([{"frame": str(i), "boxes": [b("player", 0)]} for i in range(100)])
        frames = [{"frame": str(i), "boxes": ([b("player", 0, score=0.9)] if i < tp else [])
                   + ([b("player", 500, score=0.9)] if i < fp else [])} for i in range(100)]
        return score(gt, preds(model, frames))
    return {"v1": [make("v1", p_v1, r_v1)], "v2": [make("v2", p_v2, r_v2)]}


def test_verdict_keeps_v1_without_consented_clips():
    gt = parse_eval_set({"version": "1", "setId": "s", "kind": "supplier_test", "frames": [{"frame": "a", "boxes": [b("player", 0)]}]})
    reps = {m: [score(gt, preds(m, [{"frame": "a", "boxes": [b("player", 0, score=0.9)]}], set_id="s"))] for m in ("v1", "v2")}
    v = verdict(reps)
    assert v["call"] == "keep" and "not measured" in v["reason"]


def test_verdict_switches_only_when_v2_clearly_better():
    assert verdict(_clip_reports(0.92, 0.80, 0.91, 0.90))["call"] == "switch"
    # Recall only one point up: keep.
    assert verdict(_clip_reports(0.92, 0.80, 0.92, 0.81))["call"] == "keep"
    # Recall up but precision ten points down: keep.
    assert verdict(_clip_reports(0.92, 0.80, 0.82, 0.90))["call"] == "keep"


def test_verdict_flags_v3_when_neither_reaches_the_bar():
    v = verdict(_clip_reports(0.80, 0.70, 0.79, 0.71))
    assert v["considerV3"] is True and v["meetsProductBar"] is False


def test_compare_cli_end_to_end(tmp_path):
    coco = tmp_path / "coco.json"
    coco.write_text(json.dumps(COCO))
    for m, x in (("v1", 0), ("v2", 300)):
        (tmp_path / f"{m}.json").write_text(json.dumps({
            "version": "1", "model": m, "setId": "supplier",
            "frames": [{"frame": "a.jpg", "boxes": [b("player", x, score=0.9)]}],
        }))
    out, md = tmp_path / "r.json", tmp_path / "r.md"
    assert cli(["--coco", f"supplier={coco}", "--pred", f"v1:supplier={tmp_path / 'v1.json'}",
                "--pred", f"v2:supplier={tmp_path / 'v2.json'}", "--out", str(out), "--markdown", str(md)]) == 0
    r = json.loads(out.read_text())
    assert r["models"]["v1"][0]["operating"]["player"]["recall"] == 1.0
    assert r["models"]["v2"][0]["operating"]["player"]["recall"] == 0.0
    assert r["sets"]["supplier"]["unmappedBoxes"] == {"This dataset was exported": 2}
    assert r["verdicts"][0]["call"] == "keep"
    text = md.read_text()
    assert "This dataset was exported: 2" in text and "**keep**" in text


def test_markdown_handles_missing_tracking():
    gt = gt_clip([{"frame": "0", "boxes": [b("player", 0)]}])
    r = compare({"clip": gt}, {("v1", "clip"): preds("v1", [])})
    assert "| clip | v1 |" in markdown(r)
