"""Skills challenge models: the keypoint clip the counters read and the result they hand back.

``SkillResultV1`` is the pydantic mirror of ``SkillResultV1`` in
``packages/academorix/domain/src/core/video/skills.ts``: the same fields, enums and bounds, and every
model forbids extra fields, so a result carrying a frame, a keypoint stream, a face or an athlete
id is invalid on both sides. Both are tested against
``packages/academorix/domain/src/core/video/fixtures/skill-result-v1.json``.

A ``KeypointClip`` is what a pose source produces from a clip: per frame, the body keypoints of
the one player in view (RTMPose's COCO-17 names, image pixels, a score each) and the ball's
centre, radius and score. It never leaves the job: only the counted result does.
"""

from __future__ import annotations

from typing import Literal, Optional

from pydantic import BaseModel, ConfigDict, Field

SCHEMA_VERSION = 1
MAX_CLIP_SECONDS = 60
AUTO_ACCEPT_CONFIDENCE = 0.7

Counter = Literal["keepups", "bounces", "wall_passes", "course_time"]
Unit = Literal["count", "s"]
EventKind = Literal["touch", "bounce", "wall", "start", "finish", "drop"]
Flag = Literal["ball_lost", "no_person", "several_people", "too_long", "not_finished"]

# The COCO-17 keypoints RTMPose names; a fixture may carry any subset the counters use.
KEYPOINTS = (
    "nose",
    "left_eye",
    "right_eye",
    "left_ear",
    "right_ear",
    "left_shoulder",
    "right_shoulder",
    "left_elbow",
    "right_elbow",
    "left_wrist",
    "right_wrist",
    "left_hip",
    "right_hip",
    "left_knee",
    "right_knee",
    "left_ankle",
    "right_ankle",
)


class _Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True, populate_by_name=True)


# --- the result -------------------------------------------------------------------------------


class SkillEvent(_Strict):
    """One counted moment (a touch, a bounce …) at a time in the clip."""

    kind: EventKind
    t_ms: int = Field(alias="tMs", ge=0)


class SkillResultV1(_Strict):
    """A skills attempt's result (``skill-result-v1``), as the service reads it."""

    version: Literal[1] = SCHEMA_VERSION
    counter: Counter
    value: float = Field(ge=0, le=10_000)
    unit: Unit
    confidence: float = Field(ge=0, le=1)
    duration_s: float = Field(alias="durationS", ge=0, le=MAX_CLIP_SECONDS + 1)
    frames_analysed: int = Field(alias="framesAnalysed", ge=0)
    events: list[SkillEvent] = Field(max_length=2000)
    flags: list[Flag] = Field(max_length=5)
    gpu_seconds: int = Field(alias="gpuSeconds", ge=0, le=3600)

    def to_wire(self) -> dict:
        """The result as JSON-ready data with the wire (camelCase) names."""
        return self.model_dump(by_alias=True, mode="json")


def validate_skill_result(data: dict) -> SkillResultV1:
    """Check a skill result against the schema."""
    return SkillResultV1.model_validate(data)


# --- the keypoint clip (never leaves the job) ---------------------------------------------------


class Ball(_Strict):
    """The ball in one frame: centre, radius (pixels) and score."""

    x: float
    y: float
    r: float = Field(gt=0)
    score: float = Field(ge=0, le=1)


class Frame(_Strict):
    """One frame of a keypoint clip: the player's pose, the ball and others in view."""

    t_ms: int = Field(alias="tMs", ge=0)
    # name -> [x, y, score]; absent when no person was found in the frame.
    pose: Optional[dict[str, tuple[float, float, float]]] = None
    ball: Optional[Ball] = None
    # People in view besides the player (a sibling walking past): a doubt flag, never identified.
    others: int = Field(default=0, ge=0)


class KeypointClip(_Strict):
    """A clip as keypoints: frame rate, frame size and the frames."""

    fps: float = Field(gt=0, le=120)
    width: int = Field(ge=64, le=8192)
    height: int = Field(ge=64, le=8192)
    frames: list[Frame]


class ChallengeSpec(_Strict):
    """What the backend tells the worker: the counter and its window, never who is in the clip."""

    counter: Counter
    window_s: Optional[float] = Field(default=None, alias="windowS", gt=0, le=MAX_CLIP_SECONDS)
    # The course for ``course_time``: start and finish lines as fractions of the frame width.
    start_line: float = Field(default=0.15, alias="startLine", ge=0, le=1)
    finish_line: float = Field(default=0.85, alias="finishLine", ge=0, le=1)
