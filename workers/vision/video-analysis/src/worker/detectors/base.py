"""The ``Detector`` interface (ADR 0042 rule 5): frames in, boxes with class and score out.

A real detector (RF-DETR Medium / Large, RT-DETRv2 or YOLOX, all Apache-2.0) plugs in behind this
interface after the video DPIA and the licence decision; until then only ``FakeDetector`` exists.
Ultralytics code or weights are never used here (AGPL-3.0; ``packages/academorix/cli/src/core/scripts/check/check-ai-deps.script.mjs``).

A detection carries what the next stages need and nothing else: class, score, box in pixels and
the mean kit colour inside the box (for team clustering). Never a face, a crop or an embedding.
"""

from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import dataclass
from typing import Literal, Optional, Sequence

DetectionClass = Literal["player", "goalkeeper", "referee", "ball"]


@dataclass(frozen=True)
class Frame:
    """One sampled frame: its index and time. ``pixels`` is None for the fake source."""

    index: int
    t_ms: int
    width: int
    height: int
    pixels: Optional[object] = None


@dataclass(frozen=True)
class Detection:
    """One detected object in one frame: class, score, box and kit colour."""

    cls: DetectionClass
    score: float
    # Box in pixels: x1, y1, x2, y2.
    box: tuple[float, float, float, float]
    # Mean kit colour inside the box (RGB 0-255); None for the ball.
    kit_rgb: Optional[tuple[int, int, int]] = None

    @property
    def foot_point(self) -> tuple[float, float]:
        """The bottom-centre of the box: where the player touches the pitch."""
        x1, _y1, x2, y2 = self.box
        return ((x1 + x2) / 2.0, y2)


class Detector(ABC):
    """Frames in, detections out. Implementations must be deterministic for a fixed input."""

    name: str
    version: str

    @abstractmethod
    def detect(self, frame: Frame) -> Sequence[Detection]:
        """Detections in one frame (players, goalkeepers, referees, ball)."""


class ShirtNumberReader(ABC):
    """Reads a shirt number from a player's box (OCR, e.g. PaddleOCR, Apache-2.0). Never a face."""

    @abstractmethod
    def read(self, frame: Frame, detection: Detection) -> tuple[Optional[int], float]:
        """(number or None, confidence 0..1)."""
