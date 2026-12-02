"""RF-DETR detector (Apache-2.0, Roboflow ``rfdetr``) behind the ``Detector`` interface.

- Which weights, and what their labels become, is a register record (``weights.py``, ADR 0073): by
  default the GENERIC RF-DETR Small COCO checkpoint, ``person`` -> player and ``sports ball`` ->
  ball. The football fine-tune is not shipped and is refused unless a local evaluation names it.
- Weights come from a local path (``ACADEMORIX_RFDETR_WEIGHTS``, or the job's config), never from
  the repository and never downloaded at run time. The file's SHA-256 must match the record's, and
  the checkpoint is opened with ``torch.load(weights_only=True)`` first (no pickled code runs); a
  checkpoint that needs more than plain tensors and argument namespaces is refused.
- One forward pass per frame at the lowest per-class threshold, then each class is cut at its own
  threshold (the record's, a job may override the classes the weights produce).
- The tiled ball pass (ACA-855, ``ball_pass.py``): ``detect_ball_tiles`` reads chosen tiles of a frame at
  full resolution for the ball only, where the one pass over the whole frame found none.
- Runs on Apple MPS when available, else CUDA, else CPU. With a CPU backend other than ``torch``
  (``backends.py``: ``onnx``, ``onnx-int8``, ``openvino``; ADR 0073), the verified model is
  exported at start into a private temporary directory and that artifact runs instead, on the CPU.

Ultralytics code or weights are never used here (AGPL-3.0; ``packages/academorix/cli/src/core/scripts/check/check-ai-deps.script.mjs``).
"""

from __future__ import annotations

import hashlib
import hmac
import os
import tempfile
from typing import Optional, Sequence

from .backends import (
    BACKEND_ENV,
    DEFAULT_BACKEND,
    ExportedRuntime,
    configured_backend,
    cpu_only,
    cpu_threads,
    export_artifact,
)
from .ball_pass import Tile, crop_view, tiled_ball_candidates
from .base import Detection, Detector, Frame
from .kit import kit_colour
from .weights import FOOTBALL_LABELS, DetectorWeights, configured_record, thresholds_for

# The football fine-tune's labels (``class_names_of``); the generic weights use COCO ids instead.
CLASSES = FOOTBALL_LABELS
WEIGHTS_ENV = "ACADEMORIX_RFDETR_WEIGHTS"
CHUNK = 1 << 20


class WeightsRefused(RuntimeError):
    """The checkpoint is missing or holds more than tensors (weights_only load failed)."""


def verify_digest(path: str, rec: DetectorWeights) -> None:
    """Refuse a file that is missing or whose SHA-256 is not the record's (fail closed)."""
    if not path or not os.path.isfile(path):
        raise WeightsRefused("weights file not found")
    if not rec.sha256:
        raise WeightsRefused(f"no SHA-256 recorded for {rec.key}")
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(CHUNK), b""):
            h.update(chunk)
    if not hmac.compare_digest(h.hexdigest(), rec.sha256.lower()):
        raise WeightsRefused(f"weights file is not {rec.key} (SHA-256 differs)")


def to_detections(
    rec: DetectorWeights,
    thresholds: dict[str, float],
    class_names: list[str],
    boxes,
    scores,
    class_ids,
    pixels,
) -> list[Detection]:
    """Model output -> our detections: labels mapped by the record, unmapped labels dropped, each
    class cut at its threshold, kit colour read for people (never for the ball)."""
    out: list[Detection] = []
    for box, score, cid in zip(boxes, scores, class_ids):
        c = rec.map_class(int(cid), class_names)
        if c is None or float(score) < thresholds[c]:
            continue
        b = (float(box[0]), float(box[1]), float(box[2]), float(box[3]))
        kit = kit_colour(pixels, b) if c != "ball" else None
        out.append(Detection(cls=c, score=float(score), box=b, kit_rgb=kit))
    return out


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
    """The torch device to run on: ``mps``, then ``cuda``, else ``cpu``."""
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
    """RF-DETR on one frame at a time, from verified weights (register record, SHA-256 checked) on the
    configured backend.
    """

    name = "rf-detr-small"
    version = "1"

    def __init__(
        self,
        weights_path: Optional[str] = None,
        thresholds: Optional[dict[str, float]] = None,
        variant: Optional[str] = None,
        record: Optional[DetectorWeights] = None,
        backend: Optional[str] = None,
    ):
        rec = record or configured_record()
        # Refused before any file is read: an unknown backend or thread count never builds a model.
        self.backend = configured_backend(None if backend is None else {BACKEND_ENV: backend})
        threads = cpu_threads()
        on_cpu = cpu_only() or self.backend != DEFAULT_BACKEND
        path = weights_path or os.environ.get(WEIGHTS_ENV, "")
        verify_digest(path, rec)
        ckpt = check_weights(path)
        # The football fine-tune names its logits in the checkpoint; COCO ids are fixed (weights.py).
        names = class_names_of(ckpt) if rec.label_space == "football" else []
        del ckpt
        import rfdetr

        size = variant or rec.variant
        cls = {"small": rfdetr.RFDETRSmall, "medium": rfdetr.RFDETRMedium}[size]
        self.name = f"rf-detr-{size}"
        self.version = rec.key
        self.record = rec
        # An exported CPU backend is built on the CPU, whatever accelerator the machine has.
        self.device = "cpu" if on_cpu else device_name()
        if self.device == "cpu":
            import torch

            torch.set_num_threads(threads)
        # trust_checkpoint stays False: rfdetr reloads the file with weights_only too.
        self.model = cls(pretrain_weights=path, device=self.device)
        self.class_names: list[str] = names
        self.thresholds = thresholds_for(rec, thresholds)
        self.min_threshold = min(self.thresholds.values())
        self.runtime: Optional[ExportedRuntime] = None
        self._export_dir: Optional[tempfile.TemporaryDirectory] = None
        if self.backend != DEFAULT_BACKEND:
            # The artifact lives in a private temporary directory (the job's TMPDIR), removed on close.
            self._export_dir = tempfile.TemporaryDirectory(prefix="vdet-")
            os.chmod(self._export_dir.name, 0o700)
            artifact = export_artifact(self.model, self.backend, self._export_dir.name)
            self.runtime = ExportedRuntime(self.backend, artifact, self.model.model_config.resolution, threads)
            self.name = f"{self.name}-{self.backend}"

    def close(self) -> None:
        """Remove the exported artifact (also removed when the process ends)."""
        if self._export_dir is not None:
            self._export_dir.cleanup()
            self._export_dir = None

    def detect(self, frame: Frame) -> Sequence[Detection]:
        """Detect on one frame and map the labels to our classes; none without pixels."""
        if frame.pixels is None:
            return []
        if self.runtime is not None:
            dets = self.runtime.predict(frame.pixels, threshold=self.min_threshold)
        else:
            dets = self.model.predict(frame.pixels, threshold=self.min_threshold)
        return to_detections(
            self.record,
            self.thresholds,
            self.class_names,
            dets.xyxy,
            dets.confidence,
            dets.class_id,
            frame.pixels,
        )

    def detect_ball_tiles(self, frame: Frame, tiles: Sequence[Tile]) -> list[Detection]:
        """Ball detections from reading ``tiles`` of the frame at full resolution (frame pixels).

        Each tile is cut from the frame in memory, run through the same model at the ball's own
        threshold and dropped again; only boxes of the ball class leave (no kit colour, no crop).
        """
        if frame.pixels is None or not tiles:
            return []
        import numpy as np

        threshold = self.thresholds["ball"]

        def predict(tile: Tile) -> list[Detection]:
            view = crop_view(frame.pixels, tile)
            if view is None:
                return []
            pixels = np.ascontiguousarray(view)
            if self.runtime is not None:
                dets = self.runtime.predict(pixels, threshold=threshold)
            else:
                dets = self.model.predict(pixels, threshold=threshold)
            out: list[Detection] = []
            for box, score, cid in zip(dets.xyxy, dets.confidence, dets.class_id):
                if self.record.map_class(int(cid), self.class_names) != "ball" or float(score) < threshold:
                    continue
                out.append(
                    Detection(
                        cls="ball",
                        score=float(score),
                        box=(float(box[0]), float(box[1]), float(box[2]), float(box[3])),
                    )
                )
            return out

        return tiled_ball_candidates(tiles, predict)
