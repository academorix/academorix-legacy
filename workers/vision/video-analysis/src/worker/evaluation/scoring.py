"""Scoring: per-class precision and recall, ID switches, tracks per person, shirt-number accuracy.

Matching follows the usual detection rules: per frame and class, predictions are taken in falling
score order and each is matched to the unmatched label with the highest IoU, if that IoU is at
least ``iou`` (0.5). A prediction of the wrong class is a false positive for its class and the label
a miss for its own; the extra "person" row merges player, goalkeeper and referee, so a goalkeeper
called a player still counts as a person found.

Tracking measures (clips with labelled tracks only):

- **ID switches**: for each labelled track, in frame order, every time the predicted track matched
  to it differs from the one matched last time (CLEAR-MOT's IDSW).
- **Tracks per person**: distinct predicted tracks matched to a labelled track (1.0 is perfect; the
  sample run of 13 Nov measured 1.86, ADR 0042).
- **Phantom tracks**: predicted person tracks seen on at least ``min_track_frames`` scored frames
  that never match a labelled person (a spectator, a coach, a kit bag kept as a player).
- **Shirt-number accuracy**: for each labelled track with a shirt number, the predicted track that
  matched it on the most frames; correct when that track's read equals the label. Accuracy is
  correct over labelled tracks; read precision is correct over tracks that read any number.
"""

from __future__ import annotations

from collections import Counter, defaultdict
from dataclasses import dataclass, field
from typing import Mapping, Optional, Sequence

from .sets import CLASSES, PEOPLE, Box, EvalSet, Predictions

# The operating thresholds of the owner's fine-tune (worker/detectors/rfdetr.py DEFAULT_THRESHOLDS),
# copied so scoring does not import the detector module.
OPERATING_THRESHOLDS = {"ball": 0.33, "goalkeeper": 0.62, "player": 0.22, "referee": 0.60}
SWEEP = (0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9)
ROWS = (*CLASSES, "person")


def iou(a: Sequence[float], b: Sequence[float]) -> float:
    """Intersection over union of two ``x1, y1, x2, y2`` boxes."""
    ix1, iy1 = max(a[0], b[0]), max(a[1], b[1])
    ix2, iy2 = min(a[2], b[2]), min(a[3], b[3])
    iw, ih = max(0.0, ix2 - ix1), max(0.0, iy2 - iy1)
    inter = iw * ih
    if inter <= 0:
        return 0.0
    area_a = (a[2] - a[0]) * (a[3] - a[1])
    area_b = (b[2] - b[0]) * (b[3] - b[1])
    return inter / (area_a + area_b - inter)


def _match(labels: list[Box], preds: list[Box], iou_min: float) -> list[tuple[int, int]]:
    """Greedy matching by falling score; returns (label index, prediction index) pairs."""
    order = sorted(range(len(preds)), key=lambda i: -preds[i].score)
    taken: set[int] = set()
    pairs: list[tuple[int, int]] = []
    for pi in order:
        best, best_iou = -1, iou_min
        for li, lab in enumerate(labels):
            if li in taken:
                continue
            v = iou(lab.box, preds[pi].box)
            if v >= best_iou:
                best, best_iou = li, v
        if best >= 0:
            taken.add(best)
            pairs.append((best, pi))
    return pairs


@dataclass
class Counts:
    """True positives, false positives and misses for one class."""

    tp: int = 0
    fp: int = 0
    fn: int = 0

    @property
    def precision(self) -> Optional[float]:
        """``tp / (tp + fp)``; None when nothing was predicted."""
        d = self.tp + self.fp
        return self.tp / d if d else None

    @property
    def recall(self) -> Optional[float]:
        """``tp / (tp + fn)``; None when nothing was labelled."""
        d = self.tp + self.fn
        return self.tp / d if d else None

    def as_dict(self) -> dict:
        """The counts as report JSON (ratios to 4 places)."""
        r = lambda v: None if v is None else round(v, 4)  # noqa: E731
        return {"tp": self.tp, "fp": self.fp, "fn": self.fn, "precision": r(self.precision), "recall": r(self.recall)}


def _kept(boxes: list[Box], thresholds: Mapping[str, float]) -> list[Box]:
    return [b for b in boxes if b.score >= thresholds.get(b.cls, 0.0)]


def detection_counts(
    gt: EvalSet, pred: Predictions, thresholds: Mapping[str, float], iou_min: float = 0.5
) -> dict[str, Counts]:
    """Per-class counts (plus "person") over the labelled frames."""
    out = {row: Counts() for row in ROWS}
    for key, labels in gt.frames.items():
        preds = _kept(pred.frames.get(key, []), thresholds)
        for cls in CLASSES:
            lab = [b for b in labels if b.cls == cls]
            prd = [b for b in preds if b.cls == cls]
            tp = len(_match(lab, prd, iou_min))
            out[cls].tp += tp
            out[cls].fp += len(prd) - tp
            out[cls].fn += len(lab) - tp
        lab = [b for b in labels if b.cls in PEOPLE]
        prd = [b for b in preds if b.cls in PEOPLE]
        tp = len(_match(lab, prd, iou_min))
        out["person"].tp += tp
        out["person"].fp += len(prd) - tp
        out["person"].fn += len(lab) - tp
    return out


@dataclass
class TrackingScore:
    """Tracking quality on a labelled set: ID switches, phantoms and shirt reads."""

    labelled_tracks: int = 0
    id_switches: int = 0
    tracks_per_person: Optional[float] = None
    predicted_tracks: int = 0
    phantom_tracks: int = 0
    shirt_labelled: int = 0
    shirt_read: int = 0
    shirt_correct: int = 0

    def as_dict(self) -> dict:
        """The score as report JSON (ratios to 4 places)."""
        r = lambda v: None if v is None else round(v, 4)  # noqa: E731
        return {
            "labelledTracks": self.labelled_tracks,
            "idSwitches": self.id_switches,
            "tracksPerPerson": r(self.tracks_per_person),
            "predictedTracks": self.predicted_tracks,
            "phantomTracks": self.phantom_tracks,
            "shirtNumbers": {
                "labelled": self.shirt_labelled,
                "read": self.shirt_read,
                "correct": self.shirt_correct,
                "accuracy": r(self.shirt_correct / self.shirt_labelled) if self.shirt_labelled else None,
                "readPrecision": r(self.shirt_correct / self.shirt_read) if self.shirt_read else None,
            },
        }


def _frame_order(key: str) -> tuple[int, object]:
    return (0, int(key)) if key.lstrip("-").isdigit() else (1, key)


def tracking_score(
    gt: EvalSet,
    pred: Predictions,
    thresholds: Mapping[str, float],
    iou_min: float = 0.5,
    min_track_frames: int = 3,
) -> Optional[TrackingScore]:
    """Tracking and shirt-number measures; None when the set has no labelled tracks."""
    if not any(b.track is not None for boxes in gt.frames.values() for b in boxes):
        return None
    s = TrackingScore()
    last: dict[int, int] = {}
    hits: dict[int, Counter] = defaultdict(Counter)
    shirts: dict[int, int] = {}
    pred_frames: Counter = Counter()
    pred_matched: set[int] = set()
    gt_tracks: set[int] = set()
    for key in sorted(gt.frames, key=_frame_order):
        labels = [b for b in gt.frames[key] if b.cls in PEOPLE]
        preds = [b for b in _kept(pred.frames.get(key, []), thresholds) if b.cls in PEOPLE]
        for b in labels:
            if b.track is not None:
                gt_tracks.add(b.track)
                if b.shirt is not None:
                    shirts[b.track] = b.shirt
        for b in preds:
            if b.track is not None:
                pred_frames[b.track] += 1
        for li, pi in _match(labels, preds, iou_min):
            gtid, ptid = labels[li].track, preds[pi].track
            if ptid is not None:
                pred_matched.add(ptid)
            if gtid is None or ptid is None:
                continue
            if gtid in last and last[gtid] != ptid:
                s.id_switches += 1
            last[gtid] = ptid
            hits[gtid][ptid] += 1
    s.labelled_tracks = len(gt_tracks)
    if gt_tracks:
        s.tracks_per_person = sum(len(hits[t]) for t in gt_tracks) / len(gt_tracks)
    long_tracks = {t for t, n in pred_frames.items() if n >= min_track_frames}
    s.predicted_tracks = len(long_tracks)
    s.phantom_tracks = len(long_tracks - pred_matched)
    for gtid, shirt in shirts.items():
        s.shirt_labelled += 1
        if not hits[gtid]:
            continue
        ptid = hits[gtid].most_common(1)[0][0]
        read = pred.track_shirts.get(ptid)
        if read is not None:
            s.shirt_read += 1
            if read == shirt:
                s.shirt_correct += 1
    return s


@dataclass
class ModelReport:
    """One model on one set: counts at its operating thresholds, the sweep and tracking."""

    model: str
    set_id: str
    kind: str
    thresholds: dict[str, float]
    operating: dict[str, Counts]
    sweep: dict[float, dict[str, Counts]] = field(default_factory=dict)
    tracking: Optional[TrackingScore] = None
    frames_scored: int = 0
    frames_missing: int = 0

    def best_f1(self) -> dict[str, Optional[dict]]:
        """Per class, the swept threshold with the best F1 (None when no row scores)."""
        out: dict[str, Optional[dict]] = {}
        for row in ROWS:
            best: Optional[dict] = None
            for t, rows in self.sweep.items():
                c = rows[row]
                p, r = c.precision, c.recall
                if p is None or r is None or p + r == 0:
                    continue
                f1 = 2 * p * r / (p + r)
                if best is None or f1 > best["f1"]:
                    best = {"threshold": t, "f1": round(f1, 4), "precision": round(p, 4), "recall": round(r, 4)}
            out[row] = best
        return out

    def as_dict(self) -> dict:
        """The report as JSON."""
        return {
            "model": self.model,
            "setId": self.set_id,
            "kind": self.kind,
            "framesScored": self.frames_scored,
            "framesWithoutPredictions": self.frames_missing,
            "thresholds": self.thresholds,
            "operating": {row: c.as_dict() for row, c in self.operating.items()},
            "sweep": {f"{t:.2f}": {row: c.as_dict() for row, c in rows.items()} for t, rows in self.sweep.items()},
            "bestF1": self.best_f1(),
            "tracking": self.tracking.as_dict() if self.tracking else None,
        }


def score(
    gt: EvalSet,
    pred: Predictions,
    thresholds: Optional[Mapping[str, float]] = None,
    sweep: Sequence[float] = SWEEP,
    iou_min: float = 0.5,
) -> ModelReport:
    """Everything for one model on one set. ``thresholds`` default to the operating ones."""
    th = dict(OPERATING_THRESHOLDS, **(thresholds or {}))
    rep = ModelReport(
        model=pred.model,
        set_id=gt.set_id,
        kind=gt.kind,
        thresholds=th,
        operating=detection_counts(gt, pred, th, iou_min),
        frames_scored=len(gt.frames),
        frames_missing=sum(1 for k in gt.frames if k not in pred.frames),
    )
    for t in sweep:
        rep.sweep[float(t)] = detection_counts(gt, pred, {c: float(t) for c in CLASSES}, iou_min)
    rep.tracking = tracking_score(gt, pred, th, iou_min)
    return rep
