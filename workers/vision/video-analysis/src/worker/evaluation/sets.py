"""Label and prediction files for the evaluation harness, and the COCO import of a supplier test set.

Ground truth (``EvalSet``), one JSON file per set::

    {"version": "1", "setId": "supplier-test",
     "kind": "supplier_test" | "consented_clip" | "synthetic" | "licensed_adult",
     "frames": [{"frame": "0", "boxes": [{"cls": "player", "box": [x1, y1, x2, y2],
                                          "track": 7, "shirt": 10}]}],
     "unmapped": {"<category name>": <box count>}}

``track`` and ``shirt`` are optional (a supplier still has neither). A frame listed with no boxes
is a labelled empty frame; a frame not listed is not scored. ``unmapped`` records the boxes of
categories that are not one of the four classes (the export's dropped class shows up here).

Predictions (``Predictions``), one file per model and set::

    {"version": "1", "model": "v2", "setId": "supplier-test",
     "frames": [{"frame": "0", "boxes": [{"cls": "player", "score": 0.81,
                                          "box": [x1, y1, x2, y2], "track": 3}]}],
     "tracks": {"3": {"shirt": 10, "confidence": 0.82}}}

``confidence`` (optional, 0-1) is the shirt read's confidence as the worker's identity stage computes
it; the family-bar measure (``family_bar``) uses it. The kind says where the footage came from
(``footage_gate``): ``consented_clip`` is academy footage, which no evaluation reads in this phase.

Files carry no names, athlete ids, faces, frames or image bytes; ``check_no_person_fields`` refuses
a file that tries.
"""

from __future__ import annotations

import json
from collections import Counter
from dataclasses import dataclass, field
from typing import Iterable, Mapping, Optional

from . import EVAL_SET_VERSION, PREDICTIONS_VERSION

CLASSES = ("ball", "goalkeeper", "player", "referee")
PEOPLE = ("goalkeeper", "player", "referee")
SET_KINDS = ("supplier_test", "consented_clip", "synthetic", "licensed_adult")

_BOX_KEYS_GT = {"cls", "box", "track", "shirt"}
_BOX_KEYS_PRED = {"cls", "score", "box", "track"}
# Keys that would hold a person rather than a box; refused anywhere in a file.
_PERSON_KEYS = {"name", "athleteId", "athlete_id", "firstName", "lastName", "face", "image", "crop", "pixels"}


class EvalFileError(ValueError):
    """A label or prediction file is malformed or holds a field it must not."""


@dataclass(frozen=True)
class Box:
    """One labelled or predicted box: class, pixels, score, track and shirt number."""

    cls: str
    box: tuple[float, float, float, float]
    score: float = 1.0
    track: Optional[int] = None
    shirt: Optional[int] = None


@dataclass
class EvalSet:
    """A labelled set: boxes per frame, and how many source boxes had no class."""

    set_id: str
    kind: str
    frames: dict[str, list[Box]]
    unmapped: dict[str, int] = field(default_factory=dict)


@dataclass
class Predictions:
    """One model's boxes per frame, with each track's shirt read and confidence."""

    model: str
    set_id: str
    frames: dict[str, list[Box]]
    track_shirts: dict[int, int] = field(default_factory=dict)
    track_confidence: dict[int, float] = field(default_factory=dict)


def check_no_person_fields(value: object, where: str = "file") -> None:
    """Refuse any key that would carry a person (a name, an id, a face, image data)."""
    if isinstance(value, Mapping):
        for k, v in value.items():
            if k in _PERSON_KEYS:
                raise EvalFileError(f"{where}: field '{k}' is not allowed")
            check_no_person_fields(v, where)
    elif isinstance(value, list):
        for v in value:
            check_no_person_fields(v, where)


def _box(raw: Mapping, allowed: set[str], where: str) -> Box:
    extra = set(raw) - allowed
    if extra:
        raise EvalFileError(f"{where}: unexpected box fields {sorted(extra)}")
    cls = raw.get("cls")
    if cls not in CLASSES:
        raise EvalFileError(f"{where}: unknown class {cls!r}")
    b = raw.get("box")
    if not isinstance(b, (list, tuple)) or len(b) != 4:
        raise EvalFileError(f"{where}: box must be [x1, y1, x2, y2]")
    x1, y1, x2, y2 = (float(v) for v in b)
    if x2 <= x1 or y2 <= y1:
        raise EvalFileError(f"{where}: empty box")
    track = raw.get("track")
    shirt = raw.get("shirt")
    if track is not None and not isinstance(track, int):
        raise EvalFileError(f"{where}: track must be an integer")
    if shirt is not None and (not isinstance(shirt, int) or not 0 <= shirt <= 99):
        raise EvalFileError(f"{where}: shirt must be 0-99")
    score = float(raw.get("score", 1.0))
    return Box(cls=cls, box=(x1, y1, x2, y2), score=score, track=track, shirt=shirt)


def _frames(raw: object, allowed: set[str], where: str) -> dict[str, list[Box]]:
    if not isinstance(raw, list):
        raise EvalFileError(f"{where}: frames must be a list")
    out: dict[str, list[Box]] = {}
    for f in raw:
        key = str(f.get("frame"))
        if key in out:
            raise EvalFileError(f"{where}: frame {key} listed twice")
        out[key] = [_box(b, allowed, f"{where} frame {key}") for b in f.get("boxes", [])]
    return out


def parse_eval_set(data: Mapping) -> EvalSet:
    """Check and read an eval set (no person fields, known version and kind)."""
    check_no_person_fields(data, "eval set")
    if str(data.get("version")) != EVAL_SET_VERSION:
        raise EvalFileError("eval set: unsupported version")
    kind = data.get("kind")
    if kind not in SET_KINDS:
        raise EvalFileError(f"eval set: kind must be one of {SET_KINDS}")
    return EvalSet(
        set_id=str(data.get("setId", "")),
        kind=kind,
        frames=_frames(data.get("frames"), _BOX_KEYS_GT, "eval set"),
        unmapped={str(k): int(v) for k, v in (data.get("unmapped") or {}).items()},
    )


def parse_predictions(data: Mapping) -> Predictions:
    """Check and read a predictions file (no person fields, known version)."""
    check_no_person_fields(data, "predictions")
    if str(data.get("version")) != PREDICTIONS_VERSION:
        raise EvalFileError("predictions: unsupported version")
    shirts: dict[int, int] = {}
    confidence: dict[int, float] = {}
    for k, v in (data.get("tracks") or {}).items():
        s = v.get("shirt") if isinstance(v, Mapping) else None
        if isinstance(s, int):
            shirts[int(k)] = s
        c = v.get("confidence") if isinstance(v, Mapping) else None
        if c is not None:
            if isinstance(c, bool) or not isinstance(c, (int, float)) or not 0.0 <= c <= 1.0:
                raise EvalFileError("predictions: a track's confidence must be 0-1")
            confidence[int(k)] = float(c)
    return Predictions(
        model=str(data.get("model", "")),
        set_id=str(data.get("setId", "")),
        frames=_frames(data.get("frames"), _BOX_KEYS_PRED, "predictions"),
        track_shirts=shirts,
        track_confidence=confidence,
    )


def load_eval_set(path: str) -> EvalSet:
    """Read an eval set JSON file."""
    with open(path, encoding="utf-8") as fh:
        return parse_eval_set(json.load(fh))


def load_predictions(path: str) -> Predictions:
    """Read a predictions JSON file."""
    with open(path, encoding="utf-8") as fh:
        return parse_predictions(json.load(fh))


def predictions_to_dict(p: Predictions) -> dict:
    """Predictions as JSON (scores and boxes rounded)."""
    return {
        "version": PREDICTIONS_VERSION,
        "model": p.model,
        "setId": p.set_id,
        "frames": [
            {
                "frame": k,
                "boxes": [
                    {"cls": b.cls, "score": round(b.score, 4), "box": [round(v, 2) for v in b.box]}
                    | ({"track": b.track} if b.track is not None else {})
                    for b in boxes
                ],
            }
            for k, boxes in p.frames.items()
        ],
        "tracks": {
            str(t): {"shirt": s}
            | ({"confidence": round(p.track_confidence[t], 4)} if t in p.track_confidence else {})
            for t, s in sorted(p.track_shirts.items())
        },
    }


def eval_set_to_dict(s: EvalSet) -> dict:
    """An eval set as JSON (boxes rounded)."""
    return {
        "version": EVAL_SET_VERSION,
        "setId": s.set_id,
        "kind": s.kind,
        "frames": [
            {
                "frame": k,
                "boxes": [
                    {"cls": b.cls, "box": [round(v, 2) for v in b.box]}
                    | ({"track": b.track} if b.track is not None else {})
                    | ({"shirt": b.shirt} if b.shirt is not None else {})
                    for b in boxes
                ],
            }
            for k, boxes in s.frames.items()
        ],
        "unmapped": dict(sorted(s.unmapped.items())),
    }


def from_coco(
    coco: Mapping,
    set_id: str = "supplier-test",
    remap: Optional[Mapping[str, str]] = None,
) -> EvalSet:
    """A supplier test set from a COCO export (Roboflow's "COCO JSON").

    Categories are matched to the four classes by name (case-insensitive). ``remap`` sends another
    category to one of them (``{"<dropped class name>": "player"}`` tests the hypothesis that the
    dropped boxes are players). Every other category is counted in ``unmapped`` and not scored, so
    its boxes neither help nor hurt either model; the count is what the dropped-class note needs.
    Frames are keyed by the image's file name.
    """
    remap = {k.strip().lower(): v for k, v in (remap or {}).items()}
    for v in remap.values():
        if v not in CLASSES:
            raise EvalFileError(f"remap target {v!r} is not a class")
    cat_name = {int(c["id"]): str(c["name"]) for c in coco.get("categories", [])}
    images = {int(i["id"]): str(i.get("file_name", i["id"])) for i in coco.get("images", [])}
    frames: dict[str, list[Box]] = {name: [] for name in images.values()}
    unmapped: Counter = Counter()
    for a in coco.get("annotations", []):
        name = cat_name.get(int(a["category_id"]), str(a["category_id"]))
        key = name.strip().lower()
        cls = remap.get(key, key if key in CLASSES else None)
        if cls is None:
            unmapped[name] += 1
            continue
        x, y, w, h = (float(v) for v in a["bbox"])
        if w <= 0 or h <= 0:
            continue
        frames.setdefault(images.get(int(a["image_id"]), str(a["image_id"])), []).append(
            Box(cls=cls, box=(x, y, x + w, y + h))
        )
    return EvalSet(set_id=set_id, kind="supplier_test", frames=frames, unmapped=dict(unmapped))


def category_counts(coco: Mapping) -> dict[str, int]:
    """Boxes per category name in a COCO export, every category (for the dropped-class note)."""
    names = {int(c["id"]): str(c["name"]) for c in coco.get("categories", [])}
    counts: Counter = Counter(names.get(int(a["category_id"]), str(a["category_id"])) for a in coco.get("annotations", []))
    for n in names.values():
        counts.setdefault(n, 0)
    return dict(sorted(counts.items()))


def all_classes(boxes: Iterable[Box]) -> set[str]:
    """The classes present in some boxes."""
    return {b.cls for b in boxes}
