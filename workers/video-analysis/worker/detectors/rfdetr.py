"""RF-DETR detector (Apache-2.0, Roboflow ``rfdetr``) behind the ``Detector`` interface.

- Weights come from a local path (``ACADEMORIX_RFDETR_WEIGHTS``, or the job's config), never from
  the repository and never downloaded at run time. The checkpoint is opened with
  ``torch.load(weights_only=True)`` first (no pickled code runs); a checkpoint that needs more than
  plain tensors and argument namespaces is refused.
- One forward pass per frame at the lowest per-class threshold, then each class is cut at its own
  threshold (the owner's fine-tuned weights: ball 0.33, goalkeeper 0.62, player 0.22, referee 0.60).
- Runs on Apple MPS when available, else CUDA, else CPU.

Ultralytics code or weights are never used here (AGPL-3.0; ``ci/scripts/check-ai-deps.mjs``).
"""

from __future__ import annotations

import os
from typing import Optional, Sequence

from .base import Detection, Detector, Frame
from .kit import kit_colour

CLASSES = ("ball", "goalkeeper", "player", "referee")
DEFAULT_THRESHOLDS = {"ball": 0.33, "goalkeeper": 0.62, "player": 0.22, "referee": 0.60}
WEIGHTS_ENV = "ACADEMORIX_RFDETR_WEIGHTS"


class WeightsRefused(RuntimeError):
    """The checkpoint is missing or holds more than tensors (weights_only load failed)."""


def check_weights(path: str) -> dict:
    """Open the checkpoint with ``weights_only=True``; returns it (tensors + plain metadata)."""
    import argparse

    import torch

    if not path or not os.path.isfile(path):
        raise WeightsRefused("weights file not found")
    # Roboflow / rfdetr checkpoints carry their training arguments as an argparse.Namespace next
    # to the tensors; that type (data only) is the one addition to the safe list.
    with torch.serialization.safe_globals([argparse.Namespace]):
        try:
            ckpt = torch.load(path, map_location="cpu", weights_only=True)
        except Exception as e:  # noqa: BLE001 - any refusal means "not plain weights"
            raise WeightsRefused(f"weights_only load refused: {type(e).__name__}") from e
    if not isinstance(ckpt, dict):
        raise WeightsRefused("unexpected checkpoint layout")
    return ckpt


def device_name() -> str:
    import torch

    if torch.backends.mps.is_available():
        return "mps"
    if torch.cuda.is_available():
        return "cuda"
    return "cpu"


DATASET_CLASS = "_dataset"


def class_names_of(ckpt: dict) -> list[str]:
    """The class name of each logit, from the checkpoint.

    Its training arguments name them when present. A Roboflow export trained on the football
    dataset has one logit more than our four classes: id 0 is the dataset's own superclass (no
    boxes after the owner dropped the junk class), then ball, goalkeeper, player, referee
    (measured on the sample: players come out as id 3). ``rfdetr``'s ``class_names`` property
    answers the COCO list for such a checkpoint, so it is never used.
    """
    args = ckpt.get("args")
    names = args.get("class_names") if isinstance(args, dict) else getattr(args, "class_names", None)
    if isinstance(names, (list, tuple)) and names and all(isinstance(n, str) for n in names):
        return list(names)
    model = ckpt.get("model") or {}
    bias = model.get("class_embed.bias") if isinstance(model, dict) else None
    logits = int(bias.shape[0]) if bias is not None else len(CLASSES)
    if logits == len(CLASSES) + 1:
        return [DATASET_CLASS, *CLASSES]
    return list(CLASSES)


class RfDetrDetector(Detector):
    name = "rf-detr-small"
    version = "1"

    def __init__(
        self,
        weights_path: Optional[str] = None,
        thresholds: Optional[dict[str, float]] = None,
        variant: str = "small",
    ):
        path = weights_path or os.environ.get(WEIGHTS_ENV, "")
        ckpt = check_weights(path)
        names = class_names_of(ckpt)
        del ckpt
        import rfdetr

        cls = {"small": rfdetr.RFDETRSmall, "medium": rfdetr.RFDETRMedium}[variant]
        self.name = f"rf-detr-{variant}"
        self.device = device_name()
        # trust_checkpoint stays False: rfdetr reloads the file with weights_only too.
        self.model = cls(pretrain_weights=path, device=self.device)
        self.class_names: list[str] = names
        self.thresholds = dict(DEFAULT_THRESHOLDS, **(thresholds or {}))
        self.min_threshold = min(self.thresholds.values())

    def _class(self, class_id: int) -> Optional[str]:
        names = self.class_names
        if 0 <= class_id < len(names):
            n = names[class_id].strip().lower()
            return n if n in CLASSES else None
        return None

    def detect(self, frame: Frame) -> Sequence[Detection]:
        if frame.pixels is None:
            return []
        dets = self.model.predict(frame.pixels, threshold=self.min_threshold)
        out: list[Detection] = []
        for box, score, cid in zip(dets.xyxy, dets.confidence, dets.class_id):
            c = self._class(int(cid))
            if c is None or float(score) < self.thresholds[c]:
                continue
            b = (float(box[0]), float(box[1]), float(box[2]), float(box[3]))
            kit = kit_colour(frame.pixels, b) if c != "ball" else None  # type: ignore[arg-type]
            out.append(Detection(cls=c, score=float(score), box=b, kit_rgb=kit))  # type: ignore[arg-type]
        return out
