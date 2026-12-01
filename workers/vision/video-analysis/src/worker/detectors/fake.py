"""The fake detector: deterministic synthetic boxes from a scripted small-sided match.

No model, no video, no randomness: every position is a closed-form function of time, so the
same job spec always gives the same detections, and therefore the same result JSON (the shared
fixture ``packages/academorix/domain/src/core/video/fixtures/result-v1.json`` is this pipeline's
output for ``__tests__/fixtures/job-spec-v1.json``).

The camera is a perfect top-down view: pixel = metres scaled to the frame. The pitch stage's
homography maps it back.
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Optional, Sequence

from .base import Detection, Detector, Frame, ShirtNumberReader

HOME_KIT = (200, 30, 40)
AWAY_KIT = (30, 60, 200)
REF_KIT = (20, 20, 20)
BOX_W_M = 0.8
BOX_H_M = 1.9


@dataclass(frozen=True)
class ScriptedPlayer:
    """One scripted person on the fake pitch: side, role, number and how they move."""

    side: str  # home | away | referee
    role: str  # player | goalkeeper | referee
    number: Optional[int]
    # Shirt number legibility (the fake OCR's confidence).
    legibility: float
    base_x: float
    base_y: float
    amp_x: float
    amp_y: float
    period_s: float
    phase: float
    # Fraction of frames the player is hidden (occlusion), spread evenly.
    hidden: float = 0.0
    # A burst every `burst_every_s` (0 = never): out along x at `burst_mps` for 2 s, back at half
    # speed for 4 s. The sprints the events stage should find.
    burst_every_s: float = 0.0
    burst_mps: float = 0.0
    burst_offset_s: float = 0.0


# A 6-a-side match on a 60 x 40 m pitch, home attacking towards x = 60.
SCRIPT: tuple[ScriptedPlayer, ...] = (
    ScriptedPlayer("home", "goalkeeper", 1, 0.95, 3.0, 20.0, 1.0, 3.0, 20.0, 0.0),
    ScriptedPlayer("home", "player", 4, 0.92, 14.0, 10.0, 4.0, 2.5, 30.0, 0.4, 0.0, 90.0, 6.0, 11.0),
    ScriptedPlayer("home", "player", 6, 0.62, 14.0, 30.0, 4.0, 2.5, 34.0, 1.1, 0.4, 70.0, 6.6, 23.0),
    ScriptedPlayer("home", "player", 8, 0.9, 27.0, 20.0, 5.0, 3.0, 36.0, 2.0, 0.0, 60.0, 6.4, 5.0),
    ScriptedPlayer("home", "player", 10, 0.93, 40.0, 10.0, 5.0, 2.5, 32.0, 2.7, 0.0, 50.0, 7.2, 17.0),
    ScriptedPlayer("home", "player", 14, 0.66, 40.0, 30.0, 5.0, 2.5, 38.0, 0.9, 0.0, 40.0, 7.6, 29.0),
    ScriptedPlayer("away", "goalkeeper", 1, 0.94, 57.0, 20.0, 1.0, 3.0, 22.0, 1.5),
    ScriptedPlayer("away", "player", 3, 0.9, 46.0, 10.0, 4.0, 2.5, 31.0, 0.2, 0.0, 100.0, 5.9, 41.0),
    ScriptedPlayer("away", "player", 5, 0.88, 46.0, 30.0, 4.0, 2.5, 33.0, 1.7, 0.0, 80.0, 6.2, 37.0),
    ScriptedPlayer("away", "player", 7, 0.91, 33.0, 20.0, 5.0, 3.0, 35.0, 2.4, 0.0, 65.0, 6.8, 13.0),
    ScriptedPlayer("away", "player", 9, 0.9, 20.0, 10.0, 5.0, 2.5, 29.0, 3.0, 0.0, 55.0, 7.0, 47.0),
    ScriptedPlayer("away", "player", 11, 0.87, 20.0, 30.0, 4.5, 2.5, 37.0, 0.6, 0.0, 75.0, 6.5, 3.0),
    ScriptedPlayer("referee", "referee", None, 0.0, 30.0, 37.0, 10.0, 1.0, 45.0, 0.0),
)

# Ball possession changes every POSSESSION_S seconds, cycling through outfield players in this
# order (indexes into SCRIPT). Consecutive same-side holders make a pass.
POSSESSION_S = 6
POSSESSION_ORDER = (1, 3, 4, 5, 9, 10, 2, 3, 4, 8, 11, 7, 1, 4, 5, 3)
# Every SHOT_EVERY_S seconds the current holder shoots: the ball sits in the goal mouth for 1 s.
SHOT_EVERY_S = 75


def player_position(p: ScriptedPlayer, t_s: float) -> tuple[float, float]:
    """Where a scripted player is on the pitch (metres) at ``t_s`` seconds."""
    w = 2.0 * math.pi / p.period_s
    x = p.base_x + p.amp_x * math.sin(w * t_s + p.phase)
    y = p.base_y + p.amp_y * math.sin(0.5 * w * t_s + 2.0 * p.phase)
    if p.burst_every_s > 0 and t_s >= p.burst_offset_s:
        tau = (t_s - p.burst_offset_s) % p.burst_every_s
        # Attack towards the opponents' goal: home runs to +x, away to -x.
        direction = 1.0 if p.side == "home" else -1.0
        if tau < 2.0:
            x += direction * p.burst_mps * tau
        elif tau < 6.0:
            x += direction * p.burst_mps * (2.0 - (tau - 2.0) / 2.0)
    return (x, y)


def is_hidden(p: ScriptedPlayer, frame_index: int) -> bool:
    """Whether a scripted player is occluded in this frame (one-second blocks, spread evenly)."""
    if p.hidden <= 0:
        return False
    # Hidden in one-second blocks spread evenly (a player behind another for a moment), so the
    # tracker keeps the track but sees it on fewer frames: lower coverage, lower confidence.
    block = (frame_index // 5) % 10
    return block % 2 == 0 and block < round(p.hidden * 10) * 2


def holder_index(t_s: float) -> int:
    """The index in ``SCRIPT`` of the player holding the ball at ``t_s`` seconds."""
    return POSSESSION_ORDER[int(t_s // POSSESSION_S) % len(POSSESSION_ORDER)]


def ball_position(t_s: float, length_m: float, width_m: float) -> tuple[float, float]:
    """Where the ball is (metres) at ``t_s``: at the holder's feet, or at goal during a shot."""
    holder = SCRIPT[holder_index(t_s)]
    if t_s >= SHOT_EVERY_S and (t_s % SHOT_EVERY_S) < 1.0:
        goal_x = length_m - 0.5 if holder.side == "home" else 0.5
        return (goal_x, width_m / 2.0)
    hx, hy = player_position(holder, t_s)
    return (hx + 0.5, hy)


class FakeDetector(Detector):
    """A scripted detector: the fake match's players, referee and ball, frame by frame."""

    name = "fake-detector"
    version = "1"

    def __init__(self, length_m: float, width_m: float):
        self.length_m = length_m
        self.width_m = width_m

    def _px(self, frame: Frame, x_m: float, y_m: float) -> tuple[float, float]:
        return (x_m / self.length_m * frame.width, y_m / self.width_m * frame.height)

    def _box(self, frame: Frame, x_m: float, y_m: float, w_m: float, h_m: float):
        # The foot point (bottom-centre) sits on the player's pitch position.
        cx, by = self._px(frame, x_m, y_m)
        w = w_m / self.length_m * frame.width
        h = h_m / self.width_m * frame.height
        return (cx - w / 2.0, by - h, cx + w / 2.0, by)

    def detect(self, frame: Frame) -> Sequence[Detection]:
        """The scripted detections for one frame (hidden players left out)."""
        t_s = frame.t_ms / 1000.0
        out: list[Detection] = []
        for p in SCRIPT:
            if is_hidden(p, frame.index):
                continue
            x, y = player_position(p, t_s)
            kit = HOME_KIT if p.side == "home" else AWAY_KIT if p.side == "away" else REF_KIT
            out.append(
                Detection(
                    cls=p.role,  # type: ignore[arg-type]
                    score=0.9,
                    box=self._box(frame, x, y, BOX_W_M, BOX_H_M),
                    kit_rgb=kit,
                )
            )
        bx, by = ball_position(t_s, self.length_m, self.width_m)
        out.append(Detection(cls="ball", score=0.8, box=self._box(frame, bx, by, 0.3, 0.3)))
        return out


class FakeShirtReader(ShirtNumberReader):
    """Reads the scripted number of the nearest scripted player (no OCR, no image)."""

    def __init__(self, length_m: float, width_m: float):
        self.length_m = length_m
        self.width_m = width_m

    def read(self, frame: Frame, detection: Detection) -> tuple[Optional[int], float]:
        """The scripted shirt number of the player nearest the detection, with its legibility."""
        fx, fy = detection.foot_point
        x = fx / frame.width * self.length_m
        y = fy / frame.height * self.width_m
        t_s = frame.t_ms / 1000.0
        best: Optional[ScriptedPlayer] = None
        best_d = 1e9
        for p in SCRIPT:
            px, py = player_position(p, t_s)
            d = (px - x) ** 2 + (py - y) ** 2
            if d < best_d:
                best, best_d = p, d
        if best is None or best.number is None:
            return (None, 0.0)
        return (best.number, best.legibility)
