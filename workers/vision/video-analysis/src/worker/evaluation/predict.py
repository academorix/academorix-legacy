"""Make a predictions file by running one set of weights over local frames (opt-in, local only).

    # A synthetic or licensed adult clip (frames keyed by index at --fps, the labels' rate):
    ~/.cache/academorix/video-venv/bin/python -m worker.evaluation.predict --model coco \\
        --weights ~/.cache/academorix/video-models/rfdetr-small-coco/rf-detr-small.pth \\
        --video ~/academorix-eval/adult-clip-1.mp4 --source licensed_adult --fps 1 \\
        --set-id adult-clip-1 --out coco-adult-1.json

    # The supplier test set (a folder of images; frames keyed by file name, as from_coco does):
    ... --images ~/academorix-eval/supplier-test/ --source supplier_test --set-id supplier \\
        --out coco-supplier.json

``--source`` says where the footage came from (``footage_gate``) and is checked before anything is
read: academy footage (``consented_clip``) is refused in every case in this phase, because evaluating
on it needs its own consent purpose and DPIA row (ADR 0073 decision 5).

``--weights-key`` names the register record (``detectors/weights.py``: class map, thresholds,
SHA-256; default the generic COCO weights). A record that is not shipped (the football fine-tune)
may be named here for a local comparison only; it never produces a result in the pipeline.

It needs the local ML venv and the weights (README "Real pipeline on this machine"); nothing is
downloaded and nothing leaves the machine. Boxes are written at a low score floor (``--floor``) so
``compare`` can sweep thresholds; tracking (ByteTrack, the pipeline's settings) and shirt reads
(PaddleOCR on the shirt area about once a second per track) run on the boxes that pass the model's
operating thresholds, exactly as the worker does; each track's shirt confidence is computed as the
identity stage does it (the winner's share of the read weight times the mean read confidence). The
output holds boxes, scores, track numbers and shirt numbers only: never a frame, a crop, a face or
an athlete.
"""

from __future__ import annotations

import argparse
import json
import os
from collections import Counter, defaultdict
from typing import Optional, Sequence

from .footage_gate import check_source
from .sets import PEOPLE, SET_KINDS, Box, Predictions, predictions_to_dict

IMAGE_EXT = (".jpg", ".jpeg", ".png")


def _detector(weights: str, floor: float, weights_key: Optional[str] = None):
    from ..detectors.rfdetr import RfDetrDetector
    from ..detectors.weights import weights_record

    rec = weights_record(weights_key, allow_unshipped=True)
    # Every class at the floor: the operating cut is applied below and again in compare.
    return RfDetrDetector(weights_path=weights, thresholds={c: floor for c in rec.thresholds}, record=rec)


def _boxes(dets) -> list[Box]:
    return [Box(cls=d.cls, score=float(d.score), box=tuple(d.box)) for d in dets]  # type: ignore[arg-type]


def predict_images(
    model: str,
    weights: str,
    folder: str,
    set_id: str,
    floor: float,
    weights_key: Optional[str] = None,
    *,
    source: str,
) -> Predictions:
    """Run one set of weights over a folder of frames (design or licensed sources only)."""
    check_source(source)
    import cv2

    from ..detectors.base import Frame

    det = _detector(weights, floor, weights_key)
    frames: dict[str, list[Box]] = {}
    for i, name in enumerate(sorted(os.listdir(folder))):
        if not name.lower().endswith(IMAGE_EXT):
            continue
        bgr = cv2.imread(os.path.join(folder, name))
        if bgr is None:
            continue
        rgb = bgr[:, :, ::-1].copy()
        frames[name] = _boxes(det.detect(Frame(i, 0, rgb.shape[1], rgb.shape[0], pixels=rgb)))
        del rgb, bgr
    return Predictions(model=model, set_id=set_id, frames=frames)


def predict_video(
    model: str,
    weights: str,
    video: str,
    set_id: str,
    fps: float,
    floor: float,
    thresholds: Optional[dict[str, float]] = None,
    weights_key: Optional[str] = None,
    *,
    source: str,
) -> Predictions:
    """Run one set of weights, the tracker and the shirt reader over a video (design or licensed sources
    only; academy footage is refused before anything is read).
    """
    # Before any import or read: academy footage is refused in every case (footage_gate).
    check_source(source)
    import supervision as sv

    from ..detectors.ocr import PaddleShirtReader, number_crop
    from ..real import _sv_detections
    from ..stages.frames import ffmpeg_frames, probe_video

    det = _detector(weights, floor, weights_key)
    # The record's operating thresholds (not the fine-tune's), unless the caller passes its own.
    th = dict(det.record.thresholds, **(thresholds or {}))
    reader = PaddleShirtReader()
    tracker = sv.ByteTrack(
        track_activation_threshold=0.25,
        lost_track_buffer=int(round(fps * 2)),
        minimum_matching_threshold=0.8,
        frame_rate=max(1, int(round(fps))),
        minimum_consecutive_frames=2,
    )
    frames: dict[str, list[Box]] = {}
    votes: dict[int, Counter] = defaultdict(Counter)
    read_confs: dict[int, list[float]] = defaultdict(list)
    last_ocr: dict[int, int] = {}
    for frame in ffmpeg_frames(video, fps, probe_video(video)):
        dets = list(det.detect(frame))
        people = [d for d in dets if d.cls in PEOPLE and d.score >= th[d.cls]]
        tracked = tracker.update_with_detections(_sv_detections(people))
        track_of: dict[int, int] = {int(i): int(t) for i, t in zip(tracked.class_id, tracked.tracker_id)}
        out: list[Box] = []
        people_ids = {id(d): n for n, d in enumerate(people)}
        for d in dets:
            n = people_ids.get(id(d))
            tid = track_of.get(n) if n is not None else None
            out.append(Box(cls=d.cls, score=float(d.score), box=tuple(d.box), track=tid))  # type: ignore[arg-type]
            if tid is None or d.cls == "referee" or frame.index - last_ocr.get(tid, -(10**9)) < fps:
                continue
            crop = number_crop(frame.pixels, d.box)  # type: ignore[arg-type]
            if crop is None:
                continue
            num, conf = reader.read_crop(crop)
            del crop
            last_ocr[tid] = frame.index
            if num is not None:
                votes[tid][num] += conf
                read_confs[tid].append(conf)
        frames[str(frame.index)] = out
        del frame
    shirts = {t: c.most_common(1)[0][0] for t, c in votes.items() if c}
    return Predictions(
        model=model, set_id=set_id, frames=frames, track_shirts=shirts, track_confidence=shirt_confidence(votes, read_confs)
    )


def shirt_confidence(votes: dict[int, Counter], read_confs: dict[int, list[float]]) -> dict[int, float]:
    """Per track: the winning number's share of the read weight times the mean read confidence
    (``worker/stages/identity.py``), clamped to 0-1."""
    out: dict[int, float] = {}
    for t, c in votes.items():
        total = sum(c.values())
        confs = read_confs.get(t) or []
        if not c or total <= 0 or not confs:
            continue
        share = c.most_common(1)[0][1] / total
        out[t] = min(1.0, max(0.0, share * (sum(confs) / len(confs))))
    return out


def cli(argv: Optional[Sequence[str]] = None) -> int:
    """Run one set of weights over local frames or a video and write the predictions JSON."""
    ap = argparse.ArgumentParser(description="Run one set of weights over local frames (ACA-850).")
    ap.add_argument("--model", required=True, help="label for the weights, e.g. v1 or v2")
    ap.add_argument("--weights", required=True)
    ap.add_argument("--weights-key", default=None, help="register key (default: the generic COCO weights)")
    src = ap.add_mutually_exclusive_group(required=True)
    src.add_argument("--video")
    src.add_argument("--images")
    ap.add_argument(
        "--source",
        required=True,
        choices=SET_KINDS,
        help="where the footage came from; consented_clip (academy footage) is refused in this phase",
    )
    ap.add_argument("--fps", type=float, default=1.0)
    ap.add_argument("--floor", type=float, default=0.05)
    ap.add_argument("--set-id", required=True)
    ap.add_argument("--thresholds", default=None, help="JSON file of per-class operating thresholds")
    ap.add_argument("--out", required=True)
    a = ap.parse_args(argv)
    check_source(a.source)
    th = None
    if a.thresholds:
        with open(a.thresholds, encoding="utf-8") as fh:
            th = {k: float(v) for k, v in json.load(fh).items()}
    if a.video:
        p = predict_video(a.model, a.weights, a.video, a.set_id, a.fps, a.floor, th, a.weights_key, source=a.source)
    else:
        p = predict_images(a.model, a.weights, a.images, a.set_id, a.floor, a.weights_key, source=a.source)
    with open(a.out, "w", encoding="utf-8") as fh:
        json.dump(predictions_to_dict(p), fh)
    return 0


if __name__ == "__main__":
    raise SystemExit(cli())
