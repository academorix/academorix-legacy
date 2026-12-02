"""Ball tracker (ACA-855): one ball per frame, kept consistent over time, short gaps filled.

The detector answers every frame on its own: no ball in a third of them, and sometimes a second
"ball" (a head, a boot, a line marking). This stage keeps one ball path:

- **Pick.** With a recent fix, the candidate nearest the last fix that is inside the speed gate; a
  candidate outside the gate is taken only when it scores at least ``REACQUIRE_SCORE`` (the ball
  really moved, or the track was wrong). With no recent fix, the best-scoring candidate.
- **Fill.** When the ball is found again after a gap of at most ``MAX_GAP_S`` seconds, the missing
  frames between the two fixes are filled by straight-line interpolation, marked ``filled`` with half
  the weaker end's score. A longer gap is left open (the ball was out of play, or hidden): never
  guessed across, and nothing is extrapolated past the last fix.

Pure: pixels in, pixels out, no frame is kept. The pixel speed gate is a share of the frame width per
second, so it needs no calibration (the venue homography is applied to the path afterwards).
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Optional, Sequence

from ..detectors.base import Detection

# A gap this short (seconds) is filled; a longer one is left open.
MAX_GAP_S = 1.0
# The ball can cross this share of the frame width in a second (a hard kick at a wide camera).
MAX_SPEED_FRAC_PER_S = 0.5
# The gate never closes below this share of the frame width (jitter, a slow or bouncing ball).
MIN_GATE_FRAC = 0.03
# A candidate outside the gate is accepted only at this score or better.
REACQUIRE_SCORE = 0.6
# A filled point carries this share of the weaker end's score.
FILL_SCORE_SHARE = 0.5


@dataclass(frozen=True)
class BallFix:
    """One ball position: frame index and time, box centre and size in pixels, score and where it came from
    (``detected``: full-frame pass, ``tiled``: tile pass, ``filled``: interpolated across a gap)."""

    frame_index: int
    t_ms: int
    cx: float
    cy: float
    w: float
    h: float
    score: float
    source: str

    def as_detection(self) -> Detection:
        """The fix as a ball detection (box around the centre)."""
        return Detection(
            cls="ball",
            score=self.score,
            box=(self.cx - self.w / 2, self.cy - self.h / 2, self.cx + self.w / 2, self.cy + self.h / 2),
        )


def _centre_size(d: Detection) -> tuple[float, float, float, float]:
    x1, y1, x2, y2 = d.box
    return ((x1 + x2) / 2.0, (y1 + y2) / 2.0, x2 - x1, y2 - y1)


class BallTracker:
    """Feed ``update`` every analysis frame in order; read ``fixes`` at the end."""

    def __init__(self, fps: float, frame_width: int, max_gap_s: float = MAX_GAP_S):
        self.fps = float(fps)
        self.frame_width = int(frame_width)
        self.max_gap_frames = max(1, int(round(max_gap_s * self.fps)))
        self.fixes: list[BallFix] = []
        self._last_detected: Optional[BallFix] = None

    # What the caller needs to decide whether and where to look again.
    def has_recent_ball(self, frame_index: int) -> bool:
        """Whether a ball was fixed within the fill window before ``frame_index``."""
        last = self._last_detected
        return last is not None and 0 < frame_index - last.frame_index <= self.max_gap_frames

    def search_window(self, frame_index: int) -> Optional[tuple[tuple[float, float], float]]:
        """(centre, half-side in pixels) where the ball can be now, or None with no recent ball."""
        last = self._last_detected
        if last is None or not self.has_recent_ball(frame_index):
            return None
        return ((last.cx, last.cy), self._gate_px(frame_index - last.frame_index) + last.w)

    def _gate_px(self, gap_frames: int) -> float:
        gap_s = max(1, gap_frames) / self.fps
        return max(MIN_GATE_FRAC, MAX_SPEED_FRAC_PER_S * gap_s) * self.frame_width

    def _pick(self, frame_index: int, cands: Sequence[Detection]) -> Optional[Detection]:
        if not cands:
            return None
        last = self._last_detected
        if last is None or frame_index - last.frame_index > self.max_gap_frames:
            return max(cands, key=lambda d: d.score)
        gate = self._gate_px(frame_index - last.frame_index)

        def dist(d: Detection) -> float:
            cx, cy, _w, _h = _centre_size(d)
            return ((cx - last.cx) ** 2 + (cy - last.cy) ** 2) ** 0.5

        inside = [d for d in cands if dist(d) <= gate]
        if inside:
            return min(inside, key=dist)
        best = max(cands, key=lambda d: d.score)
        return best if best.score >= REACQUIRE_SCORE else None

    def update(self, frame_index: int, t_ms: int, cands: Sequence[Detection], tiled: bool = False) -> Optional[BallFix]:
        """Take this frame's ball candidates (frame pixels); returns the fix kept, or None.

        ``tiled`` marks candidates that came from the tile pass. Frames between the previous fix and
        this one are filled in when the gap is short enough.
        """
        d = self._pick(frame_index, cands)
        if d is None:
            return None
        cx, cy, w, h = _centre_size(d)
        fix = BallFix(frame_index, t_ms, cx, cy, w, h, d.score, "tiled" if tiled else "detected")
        prev = self._last_detected
        if prev is not None and 1 < frame_index - prev.frame_index <= self.max_gap_frames:
            self.fixes.extend(self._fill(prev, fix))
        self.fixes.append(fix)
        self._last_detected = fix
        return fix

    @staticmethod
    def _fill(a: BallFix, b: BallFix) -> list[BallFix]:
        span = b.frame_index - a.frame_index
        score = round(min(a.score, b.score) * FILL_SCORE_SHARE, 4)
        out = []
        for i in range(a.frame_index + 1, b.frame_index):
            k = (i - a.frame_index) / span
            out.append(
                BallFix(
                    i,
                    int(round(a.t_ms + k * (b.t_ms - a.t_ms))),
                    a.cx + k * (b.cx - a.cx),
                    a.cy + k * (b.cy - a.cy),
                    a.w + k * (b.w - a.w),
                    a.h + k * (b.h - a.h),
                    score,
                    "filled",
                )
            )
        return out

    def counts(self) -> dict[str, int]:
        """How many fixes came from each source (for the run report)."""
        out = {"detected": 0, "tiled": 0, "filled": 0}
        for f in self.fixes:
            out[f.source] += 1
        return out
