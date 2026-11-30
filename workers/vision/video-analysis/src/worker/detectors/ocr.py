"""Shirt numbers with PaddleOCR (Apache-2.0) on a track's shirt area, at a low rate.

- Only the shirt area of a player's box (``kit.torso_view`` widened to the back number) is read,
  upscaled in memory; nothing is written to disk and no crop leaves the call. Never a face.
- PaddleOCR's text recogniser (PP-OCRv5 mobile) reads the crop; only one or two digits count.
- Reads are numbers with a confidence. The squad's shirt numbers (numbers only, never who wears
  them) narrow what our side can read; the coach confirms every link in the app.
"""

from __future__ import annotations

import os
import re
from pathlib import Path
from typing import Iterable, Optional

import numpy as np

from .base import Detection, Frame, ShirtNumberReader

# The back number sits higher and wider than the kit-colour area.
NUMBER_X = (0.12, 0.88)
NUMBER_Y = (0.12, 0.58)
MIN_BOX_HEIGHT_PX = 40
TARGET_HEIGHT_PX = 64
DIGITS = re.compile(r"^\d{1,2}$")
OCR_MODEL = "PP-OCRv5_mobile_rec"
# The recogniser is read from a local directory (fetched once, hash recorded in ADR 0042); nothing
# is downloaded at run time.
OCR_DIR_ENV = "ACADEMORIX_PADDLEOCR_REC_DIR"
DEFAULT_OCR_DIR = Path.home() / ".cache/academorix/video-models/paddleocr/PP-OCRv5_mobile_rec_infer"


class OcrModelMissing(RuntimeError):
    """The local recogniser directory is missing."""


def number_crop(pixels: np.ndarray, box: tuple[float, float, float, float]) -> Optional[np.ndarray]:
    """The number area, upscaled to ``TARGET_HEIGHT_PX`` (a new small array), or None."""
    import cv2

    h, w = pixels.shape[:2]
    x1, y1, x2, y2 = box
    bw, bh = x2 - x1, y2 - y1
    if bh < MIN_BOX_HEIGHT_PX:
        return None
    a = int(max(0, x1 + NUMBER_X[0] * bw))
    b = int(min(w, x1 + NUMBER_X[1] * bw))
    c = int(max(0, y1 + NUMBER_Y[0] * bh))
    d = int(min(h, y1 + NUMBER_Y[1] * bh))
    if b - a < 4 or d - c < 4:
        return None
    view = pixels[c:d, a:b]
    scale = TARGET_HEIGHT_PX / view.shape[0]
    return cv2.resize(view, (max(8, int(view.shape[1] * scale)), TARGET_HEIGHT_PX), interpolation=cv2.INTER_CUBIC)


def parse_number(text: str, score: float, allowed: Optional[set[int]] = None) -> tuple[Optional[int], float]:
    """A shirt number from OCR text: one or two digits, 0-99, inside ``allowed`` when given."""
    t = text.strip().replace(" ", "")
    if not DIGITS.match(t):
        return (None, 0.0)
    n = int(t)
    if allowed is not None and n not in allowed:
        return (None, 0.0)
    return (n, float(max(0.0, min(1.0, score))))


class PaddleShirtReader(ShirtNumberReader):
    """Reads numbers from the shirt area; models are loaded once, on first use."""

    def __init__(self, allowed: Optional[Iterable[int]] = None):
        self.allowed = set(allowed) if allowed else None
        self._model = None
        self.reads = 0

    def _rec(self):
        if self._model is None:
            model_dir = Path(os.environ.get(OCR_DIR_ENV) or DEFAULT_OCR_DIR)
            if not (model_dir / "inference.yml").is_file():
                raise OcrModelMissing("the PaddleOCR recogniser is not on this machine")
            # Local files only: no model hoster is contacted.
            os.environ.setdefault("PADDLE_PDX_DISABLE_MODEL_SOURCE_CHECK", "True")
            from paddleocr import TextRecognition

            self._model = TextRecognition(model_name=OCR_MODEL, model_dir=str(model_dir))
        return self._model

    def read_crop(self, crop: np.ndarray) -> tuple[Optional[int], float]:
        """Read a shirt number from a crop (RGB); ``(None, 0.0)`` when none is read."""
        out = self._rec().predict(input=crop[:, :, ::-1].copy(), batch_size=1)
        self.reads += 1
        for res in out:
            data = res.json.get("res", res.json) if hasattr(res, "json") else res
            text = str(data.get("rec_text", ""))
            score = float(data.get("rec_score", 0.0))
            n, c = parse_number(text, score, None)
            if n is not None:
                return (n, c)
        return (None, 0.0)

    def read(self, frame: Frame, detection: Detection) -> tuple[Optional[int], float]:
        """Read the shirt number of one detection in a frame; ``(None, 0.0)`` without pixels or a crop."""
        if frame.pixels is None:
            return (None, 0.0)
        crop = number_crop(frame.pixels, detection.box)  # type: ignore[arg-type]
        if crop is None:
            return (None, 0.0)
        return self.read_crop(crop)


class PrecomputedReader(ShirtNumberReader):
    """Reads made during the detection pass, looked up by (frame index, box)."""

    def __init__(self, reads: dict[tuple[int, tuple[float, float, float, float]], tuple[int, float]]):
        self.reads = reads

    def read(self, frame: Frame, detection: Detection) -> tuple[Optional[int], float]:
        """The precomputed read for this frame and box, or ``(None, 0.0)``."""
        hit = self.reads.get((frame.index, detection.box))
        return hit if hit else (None, 0.0)
