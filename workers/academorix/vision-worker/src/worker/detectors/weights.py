"""The detector weights register (ADR 0073, ``apps/academorix/help/src/internal/policies/third-party-models.md``).

One record per checkpoint the worker knows: where it came from, its licence, its SHA-256, which of
its labels we use and what they become, and the per-class thresholds. The weights are a config
value: a later swap is one record plus an evaluation, never code in the stages.

- **Default: the GENERIC RF-DETR Small COCO checkpoint** (Apache-2.0, as published with ``rfdetr``
  1.12.1, ``rfdetr/assets/model_weights.py`` ``RF_DETR_SMALL``; its MD5 matched Roboflow's
  published one when the SHA-256 below was taken). Two COCO labels are used: ``person`` becomes a
  player candidate and ``sports ball`` becomes the ball. Everything else COCO knows is dropped.
- **Not shipped: the football fine-tune** ``rfdetr-small-football-v2`` (its training frames appear
  to come from a competition-use-only dataset). The record stays so the key is never mistaken for
  an unknown file and an owner's local comparison can name it; ``weights_record`` refuses it unless
  the caller is the local evaluation (``allow_unshipped=True``). Its file lives on the owner's Mac
  only.

What the generic weights cannot do (the stages keep working, these degrade; ADR 0073 "Detector"):

- **No referee class.** A referee is a ``person``, so a ``player`` track. Their kit joins the
  two-team kit-colour clustering and they land on whichever team's kit is nearer; OCR is tried on
  them (usually no number). A referee track can't reach a family on its own: identities are only
  suggested among consented roster athletes and a coach confirms every one; the 0.7 floor holds.
- **No goalkeeper class.** A goalkeeper is a ``player`` track: their (different) kit is clustered
  with the nearer team, and the "goalkeeper joins the team defending their half" rule never runs.
  Their side can be wrong until the coach corrects it in review.
- **Anyone at the touchline is a person**: coaches, substitutes, parents. More tracks and more OCR
  attempts; the minimum track length and the track cap drop the shortest, the rest reach the coach
  as unidentified tracks (never suggested as an athlete without a squad shirt number, and never
  linked without the coach's confirmation).
- **The ball** is COCO's generic ``sports ball``: small and blurred at distance, so ball-based
  events (passes, shots) are expected to be rarer than with a football fine-tune. Measured in the
  in-region evaluation before any default changes.

The thresholds here are provisional starting points for the generic weights; the evaluation on
licensed or synthetic footage sets them (ACA-850).
"""

from __future__ import annotations

import os
from dataclasses import dataclass, field
from typing import Literal, Mapping, Optional

from .base import DetectionClass

LabelSpace = Literal["coco", "football"]

# The register key the worker uses when none is configured (``ACADEMORIX_DETECTOR_WEIGHTS``).
WEIGHTS_KEY_ENV = "ACADEMORIX_DETECTOR_WEIGHTS"

# COCO category ids as RF-DETR's pretrained checkpoints predict them (sparse ids, as in
# ``rfdetr/assets/coco_classes.py``): only the two we use.
COCO_IDS: Mapping[int, str] = {1: "person", 37: "sports ball"}

# The football fine-tune's own labels (the order of its logits after the dataset superclass).
FOOTBALL_LABELS = ("ball", "goalkeeper", "player", "referee")


class UnknownWeights(ValueError):
    """The configured key is not in the register."""


class WeightsNotShipped(ValueError):
    """The configured weights are not allowed to produce results (ADR 0073)."""


@dataclass(frozen=True)
class DetectorWeights:
    """One record of the weights register: where the file is, its licence, digest and labels."""

    key: str
    # The model size the checkpoint was trained for (``rfdetr.RFDETRSmall``).
    variant: Literal["small", "medium"]
    # Where the file sits in the weights bucket (never in the repo or an image).
    object_key: str
    # The file name on a developer machine under ``~/.cache/academorix/video-models/<key>/``.
    local_file: str
    source_url: str
    licence: str
    trained_on: str
    # SHA-256 of the checkpoint; the file is refused when it differs. None = not recorded (refused).
    sha256: Optional[str]
    label_space: LabelSpace
    # Source label -> our detection class. Labels not listed are dropped.
    class_map: Mapping[str, DetectionClass]
    thresholds: Mapping[DetectionClass, float]
    shipped: bool
    note: str = ""
    # The classes these weights can produce (derived).
    classes: frozenset[DetectionClass] = field(init=False)

    def __post_init__(self) -> None:
        object.__setattr__(self, "classes", frozenset(self.class_map.values()))
        missing = self.classes - set(self.thresholds)
        if missing:
            raise ValueError(f"{self.key}: no threshold for {sorted(missing)}")

    def label_of(self, class_id: int, class_names: Optional[list[str]] = None) -> Optional[str]:
        """The source label of a predicted class id (COCO: sparse ids; football: the checkpoint's names)."""
        if self.label_space == "coco":
            return COCO_IDS.get(int(class_id))
        names = class_names or []
        if 0 <= class_id < len(names):
            return names[class_id].strip().lower()
        return None

    def map_class(self, class_id: int, class_names: Optional[list[str]] = None) -> Optional[DetectionClass]:
        """Our detection class for a predicted class id, or None (dropped)."""
        label = self.label_of(class_id, class_names)
        return self.class_map.get(label) if label is not None else None


RFDETR_SMALL_COCO = DetectorWeights(
    key="rfdetr-small-coco",
    variant="small",
    object_key="models/rfdetr-small-coco/rf-detr-small.pth",
    local_file="rf-detr-small.pth",
    source_url="https://repo.roboflow.com/rfdetr/small_coco/checkpoint_best_regular.pth",
    licence="Apache-2.0",
    trained_on="COCO (Roboflow's pretrained RF-DETR Small; rfdetr 1.12.1 registry RF_DETR_SMALL, MD5 fb37061c1af7bace359c91b723a8d5c1)",
    sha256="d81979a9213a2109345158ce9232668df4c1ae52e9b8db3f2ec0a8cbad959b33",
    label_space="coco",
    class_map={"person": "player", "sports ball": "ball"},
    # Provisional (ACA-850 sets them): a person is cut a little higher than the fine-tune's player
    # to keep touchline people out; the generic ball is small, so it is cut low and the pipeline
    # keeps only the best-scoring ball in each frame.
    thresholds={"player": 0.40, "ball": 0.20},
    shipped=True,
    note="Default detector (ADR 0073). No referee or goalkeeper class; see the module docstring.",
)

RFDETR_SMALL_FOOTBALL_V2 = DetectorWeights(
    key="rfdetr-small-football-v2",
    variant="small",
    object_key="models/rfdetr-small-football-v2/weights.pt",
    local_file="weights.pt",
    source_url="the owner's Roboflow workspace (trained weights downloaded once)",
    licence="code Apache-2.0; training data unclear (DFL Bundesliga Data Shootout frames)",
    trained_on="a fork of Roboflow Universe roboflow-jvuqo/football-players-detection-3zvbc",
    sha256="884bb3517b995369f585d42f17f3512d70c164792810f64f39f5f7307a19c600",
    label_space="football",
    class_map={c: c for c in FOOTBALL_LABELS},
    thresholds={"ball": 0.33, "goalkeeper": 0.62, "player": 0.22, "referee": 0.60},
    shipped=False,
    note="NOT SHIPPED (ADR 0073): licence unclear; file on the owner's Mac only; local comparison only.",
)

REGISTER: Mapping[str, DetectorWeights] = {w.key: w for w in (RFDETR_SMALL_COCO, RFDETR_SMALL_FOOTBALL_V2)}
DEFAULT_WEIGHTS_KEY = RFDETR_SMALL_COCO.key


def weights_record(key: Optional[str] = None, *, allow_unshipped: bool = False) -> DetectorWeights:
    """The register record for ``key`` (the default when empty). Unknown keys and, unless
    ``allow_unshipped`` (the local evaluation only), records that are not shipped are refused."""
    k = (key or "").strip() or DEFAULT_WEIGHTS_KEY
    rec = REGISTER.get(k)
    if rec is None:
        raise UnknownWeights(f"detector weights {k[:40]!r} are not in the register")
    if not rec.shipped and not allow_unshipped:
        raise WeightsNotShipped(f"detector weights {k!r} are not shipped (ADR 0073)")
    return rec


def configured_record(env: Optional[Mapping[str, str]] = None, *, allow_unshipped: bool = False) -> DetectorWeights:
    """The record named by ``ACADEMORIX_DETECTOR_WEIGHTS`` (default: the generic COCO weights)."""
    e = os.environ if env is None else env
    return weights_record(e.get(WEIGHTS_KEY_ENV), allow_unshipped=allow_unshipped)


def local_weights_path(rec: DetectorWeights, home: Optional[str] = None) -> str:
    """Where a developer machine keeps the file (never in the repo)."""
    base = home or os.path.expanduser("~")
    return os.path.join(base, ".cache", "academorix", "video-models", rec.key, rec.local_file)


def thresholds_for(rec: DetectorWeights, overrides: Optional[Mapping[str, float]] = None) -> dict[str, float]:
    """The record's thresholds, with a job's overrides for the classes these weights produce only."""
    out: dict[str, float] = dict(rec.thresholds)
    for c, v in (overrides or {}).items():
        if c in rec.classes:
            out[c] = float(v)
    return out
