"""Pydantic mirror of ``VideoResultV1`` (packages/academorix/domain/src/video/result-schema.ts).

Field names, enums and bounds match the zod schema one for one; both are tested against
``packages/academorix/domain/src/video/fixtures/result-v1.json``. Every model forbids extra
fields, so a result carrying a face crop, an embedding or an athlete id is invalid.
"""

from __future__ import annotations

from typing import Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, model_validator

SCHEMA_VERSION = 1
FAMILY_CONFIDENCE = 0.7

TeamSide = Literal["home", "away", "unknown"]
TrackRole = Literal["player", "goalkeeper", "referee"]
EventKind = Literal["sprint", "pass", "shot", "possession", "press"]
MetricKey = Literal[
    "distance_m",
    "high_speed_distance_m",
    "top_speed_mps",
    "sprints",
    "passes",
    "shots",
    "minutes_on_pitch",
    "involvements",
]
HEATMAP_MAX_COLS = 24
HEATMAP_MAX_ROWS = 16

TRACK_ID = r"^t[0-9]{1,6}$"


class _Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True, populate_by_name=True)


class Track(_Strict):
    track_id: str = Field(alias="trackId", pattern=TRACK_ID)
    team_side: TeamSide = Field(alias="teamSide")
    role: TrackRole
    shirt_number: Optional[int] = Field(alias="shirtNumber", ge=0, le=99)
    shirt_number_confidence: float = Field(alias="shirtNumberConfidence", ge=0, le=1)
    frames_seen: int = Field(alias="framesSeen", ge=0)
    avg_x_m: float = Field(alias="avgXM", ge=-10, le=200)
    avg_y_m: float = Field(alias="avgYM", ge=-10, le=200)


class Event(_Strict):
    kind: EventKind
    t_ms: int = Field(alias="tMs", ge=0)
    track_id: Optional[str] = Field(alias="trackId", pattern=TRACK_ID)
    x_m: float = Field(alias="xM", ge=-10, le=200)
    y_m: float = Field(alias="yM", ge=-10, le=200)
    confidence: float = Field(ge=0, le=1)


class PlayerMetric(_Strict):
    track_id: str = Field(alias="trackId", pattern=TRACK_ID)
    metric: MetricKey
    value: float = Field(ge=0, le=100_000)
    confidence: float = Field(ge=0, le=1)


class Heatmap(_Strict):
    """Per-mille share of a track's observed time in each pitch cell (row-major). Positions only."""

    track_id: str = Field(alias="trackId", pattern=TRACK_ID)
    cols: int = Field(ge=2, le=HEATMAP_MAX_COLS)
    rows: int = Field(ge=2, le=HEATMAP_MAX_ROWS)
    cells: list[int] = Field(max_length=HEATMAP_MAX_COLS * HEATMAP_MAX_ROWS)

    @model_validator(mode="after")
    def _grid(self) -> "Heatmap":
        if len(self.cells) != self.cols * self.rows:
            raise ValueError("a heat map has cols x rows cells")
        if any(c < 0 or c > 1000 for c in self.cells):
            raise ValueError("heat map cells are 0..1000")
        return self


class Model(_Strict):
    detector: str = Field(min_length=1, max_length=80)
    tracker: str = Field(min_length=1, max_length=80)
    version: str = Field(min_length=1, max_length=40)


class Pitch(_Strict):
    length_m: float = Field(alias="lengthM", ge=10, le=150)
    width_m: float = Field(alias="widthM", ge=5, le=100)


class VideoResultV1(_Strict):
    schema_version: Literal[1] = Field(alias="schemaVersion")
    runner: Literal["fake", "rfdetr", "batch"]
    model: Model
    duration_s: int = Field(alias="durationS", ge=1, le=4 * 3600)
    fps: float = Field(ge=1, le=60)
    gpu_seconds: int = Field(alias="gpuSeconds", ge=0, le=24 * 3600)
    pitch: Pitch
    tracks: list[Track] = Field(max_length=80)
    events: list[Event] = Field(max_length=20_000)
    metrics: list[PlayerMetric] = Field(max_length=2_000)
    heatmaps: Optional[list[Heatmap]] = Field(default=None, max_length=80)

    @model_validator(mode="after")
    def _references(self) -> "VideoResultV1":
        ids: set[str] = set()
        for t in self.tracks:
            if t.track_id in ids:
                raise ValueError(f"duplicate track {t.track_id}")
            ids.add(t.track_id)
        for e in self.events:
            if e.track_id is not None and e.track_id not in ids:
                raise ValueError(f"event names unknown track {e.track_id}")
            if e.t_ms > self.duration_s * 1000:
                raise ValueError("event after the end of the video")
        for m in self.metrics:
            if m.track_id not in ids:
                raise ValueError(f"metric names unknown track {m.track_id}")
        for h in self.heatmaps or []:
            if h.track_id not in ids:
                raise ValueError(f"heat map names unknown track {h.track_id}")
        return self

    def to_wire(self) -> dict:
        """The camelCase JSON the backend's zod schema reads."""
        out = self.model_dump(by_alias=True, mode="json")
        # zod's optional field takes no null: a result without heat maps leaves the key out.
        if out.get("heatmaps") is None:
            out.pop("heatmaps", None)
        return out


def validate_result(raw: dict) -> VideoResultV1:
    """Parse an untrusted result dict; raises ``pydantic.ValidationError`` when invalid."""
    return VideoResultV1.model_validate(raw)
