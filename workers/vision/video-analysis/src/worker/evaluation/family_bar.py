"""The 0.7 family bar and label agreement (ACA-850, cbc6fc6270:docs/plans/video-eval-doha-2026-11-27.md).

**Family bar.** The backend never sends a number below ``FAMILY_CONFIDENCE`` (0.7,
``worker/schema.py``) to development or a family, and a per-player number's confidence grows with
how much of the video its track covers (``worker/stages/metrics.py``). The evaluation measures the
same thing against labels: for each labelled person track, the share of the frames that person is
labelled on which the *dominant* predicted track (the one matched to it most often) also covers. A
labelled track whose dominant predicted track covers at least 0.7 of it **reaches the bar**: its
numbers could reach a family once a coach confirms who it is. ADR 0042's sample run had 3 of 39
tracks at the bar.

Shirt numbers at the bar: of the tracks that reach the bar and carry a labelled shirt number, how
many the dominant track reads correctly at a read confidence of at least 0.7 (``correct``) and how
many it reads **wrongly** at that confidence (``wrong``). A wrong read at the bar is a number that
would be put to a coach against the wrong child, so it is reported on its own, never averaged away.
A read with no recorded confidence counts as if it were at the bar, so a wrong read is never hidden.

**Label agreement.** A second labeller labels about one frame in ten of each clip. The primary labels
are scored against the second set as if the second were predictions (score 1.0, IoU 0.5): per-class
F1, and shirt-number agreement on the person boxes both labelled. Low agreement means the labels,
not the model, set the ceiling of what the evaluation can tell.

Plain Python, like ``scoring``: no numpy, no model, no video.
"""

from __future__ import annotations

from collections import Counter, defaultdict
from dataclasses import dataclass
from typing import Mapping, Optional

from .scoring import ROWS, _frame_order, _kept, _match, detection_counts
from .sets import CLASSES, PEOPLE, Box, EvalSet, Predictions

# The same bar as worker/schema.py FAMILY_CONFIDENCE (a test keeps them equal); copied so this module
# does not import pydantic.
FAMILY_BAR = 0.7


def _r(v: Optional[float]) -> Optional[float]:
    return None if v is None else round(v, 4)


@dataclass
class FamilyBar:
    """How many labelled tracks reach the family confidence bar, and their shirt reads."""

    labelled_tracks: int = 0
    at_bar: int = 0
    shirt_labelled_at_bar: int = 0
    shirt_correct_at_bar: int = 0
    shirt_wrong_at_bar: int = 0
    bar: float = FAMILY_BAR

    def as_dict(self) -> dict:
        """The tally as report JSON."""
        n = self.labelled_tracks
        return {
            "bar": self.bar,
            "labelledTracks": n,
            "atBar": self.at_bar,
            "shareAtBar": _r(self.at_bar / n) if n else None,
            "shirtNumbersAtBar": {
                "labelled": self.shirt_labelled_at_bar,
                "correct": self.shirt_correct_at_bar,
                "wrong": self.shirt_wrong_at_bar,
            },
        }


def family_bar(
    gt: EvalSet,
    pred: Predictions,
    thresholds: Mapping[str, float],
    iou_min: float = 0.5,
    bar: float = FAMILY_BAR,
) -> Optional[FamilyBar]:
    """The family-bar measures for one model on one set; None when the set has no labelled tracks."""
    labelled: Counter = Counter()
    hits: dict[int, Counter] = defaultdict(Counter)
    shirts: dict[int, int] = {}
    for key in sorted(gt.frames, key=_frame_order):
        labels = [b for b in gt.frames[key] if b.cls in PEOPLE]
        preds = [b for b in _kept(pred.frames.get(key, []), thresholds) if b.cls in PEOPLE]
        for b in labels:
            if b.track is not None:
                labelled[b.track] += 1
                if b.shirt is not None:
                    shirts[b.track] = b.shirt
        for li, pi in _match(labels, preds, iou_min):
            gtid, ptid = labels[li].track, preds[pi].track
            if gtid is not None and ptid is not None:
                hits[gtid][ptid] += 1
    if not labelled:
        return None
    out = FamilyBar(labelled_tracks=len(labelled), bar=bar)
    for gtid, frames in labelled.items():
        if not hits[gtid]:
            continue
        ptid, covered = hits[gtid].most_common(1)[0]
        if covered / frames < bar:
            continue
        out.at_bar += 1
        if gtid not in shirts:
            continue
        out.shirt_labelled_at_bar += 1
        read = pred.track_shirts.get(ptid)
        if read is None:
            continue
        if pred.track_confidence.get(ptid, 1.0) < bar:
            continue
        if read == shirts[gtid]:
            out.shirt_correct_at_bar += 1
        else:
            out.shirt_wrong_at_bar += 1
    return out


def label_agreement(primary: EvalSet, second: EvalSet, iou_min: float = 0.5) -> dict:
    """How far two labellers agree on the frames the second one labelled."""
    keys = list(second.frames)
    gt = EvalSet(set_id=primary.set_id, kind=primary.kind, frames={k: primary.frames.get(k, []) for k in keys})
    as_pred = Predictions(
        model="second-labeller",
        set_id=primary.set_id,
        frames={k: [Box(cls=b.cls, box=b.box, score=1.0, track=b.track) for b in second.frames[k]] for k in keys},
    )
    counts = detection_counts(gt, as_pred, {c: 0.0 for c in CLASSES}, iou_min)
    f1: dict[str, Optional[float]] = {}
    for row in ROWS:
        c = counts[row]
        d = 2 * c.tp + c.fp + c.fn
        f1[row] = _r(2 * c.tp / d) if d else None
    compared = agreed = 0
    for k in keys:
        a = [b for b in primary.frames.get(k, []) if b.cls in PEOPLE]
        s = [b for b in second.frames[k] if b.cls in PEOPLE]
        for ai, si in _match(a, s, iou_min):
            if a[ai].shirt is None or s[si].shirt is None:
                continue
            compared += 1
            agreed += int(a[ai].shirt == s[si].shirt)
    return {
        "frames": len(keys),
        "framesMissingInPrimary": sum(1 for k in keys if k not in primary.frames),
        "f1": f1,
        "shirtNumbers": {"compared": compared, "agreed": agreed, "agreement": _r(agreed / compared) if compared else None},
    }
