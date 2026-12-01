"""Pydantic mirror of ``VideoResultV1`` (packages/academorix/domain/src/core/video/result-schema.ts).

Field names, enums and bounds match the zod schema one for one; both are tested against
``packages/academorix/domain/src/core/video/fixtures/result-v1.json``. Every model forbids extra
fields, so a result carrying a face crop, an embedding or an athlete id is invalid.
"""

from __future__ import annotations

from typing import Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, model_validator

SCHEMA_VERSION = 1
FAMILY_CONFIDENCE = 0.7

TeamSide = Literal["home", "away", "unknown"]
TrackRole = Literal["player", "goalkeeper", "referee"]
EventKind = Literal["sprint", "pass", "shot", "possession", "press", "goal", "save", "set_piece"]
# Match data (``video.analysis.matchData``, ACA-2829): mirrors result-schema.ts.
SetPieceType = Literal["corner", "free_kick", "throw_in", "penalty", "goal_kick", "kick_off"]
EventOutcome = Literal["complete", "incomplete", "retained", "lost", "shot"]
PASS_OUTCOMES = ("complete", "incomplete")
PassDirection = Literal["forward", "backward", "lateral"]
PeriodSource = Literal["spec", "detected"]
PeriodMetricKey = Literal[
    "distance_m",
    "high_speed_distance_m",
    "top_speed_mps",
    "sprints",
    "passes",
    "shots",
    "minutes_on_pitch",
    "involvements",
    "passes_received",
    "presses",
]
MAX_PERIODS = 8
# The optional event fields: left out of the wire form when unset (zod's optional takes no null).
EVENT_MATCH_DATA_FIELDS = (
    "side",
    "period",
    "receiverTrackId",
    "endXM",
    "endYM",
    "direction",
    "outcome",
    "setPiece",
    "pressers",
    "detailConfidence",
)
MetricKey = Literal[
    "distance_m",
    "high_speed_distance_m",
    "top_speed_mps",
    "sprints",
    "passes",
    "shots",
    "goals",
    "saves",
    "minutes_on_pitch",
    "involvements",
]
HEATMAP_MAX_COLS = 24
HEATMAP_MAX_ROWS = 16

TRACK_ID = r"^t[0-9]{1,6}$"
# Sampled positions (``video.studioMoment``): a track id or the ball, one point per step.
PATH_ID = r"^(t[0-9]{1,6}|ball)$"
PATH_MIN_STEP_MS = 500
PATH_MAX_STEP_MS = 60_000
PATH_MAX_POINTS = 28_800


class _Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True, populate_by_name=True)


class Track(_Strict):
    """One tracked person: side, role, shirt number and where they mostly were."""

    track_id: str = Field(alias="trackId", pattern=TRACK_ID)
    team_side: TeamSide = Field(alias="teamSide")
    role: TrackRole
    shirt_number: Optional[int] = Field(alias="shirtNumber", ge=0, le=99)
    shirt_number_confidence: float = Field(alias="shirtNumberConfidence", ge=0, le=1)
    frames_seen: int = Field(alias="framesSeen", ge=0)
    avg_x_m: float = Field(alias="avgXM", ge=-10, le=200)
    avg_y_m: float = Field(alias="avgYM", ge=-10, le=200)


class Event(_Strict):
    """One timed event on the pitch (metres), optionally tied to a track."""

    kind: EventKind
    t_ms: int = Field(alias="tMs", ge=0)
    track_id: Optional[str] = Field(alias="trackId", pattern=TRACK_ID)
    x_m: float = Field(alias="xM", ge=-10, le=200)
    y_m: float = Field(alias="yM", ge=-10, le=200)
    confidence: float = Field(ge=0, le=1)
    # Match data: all absent from a result made without ``video.analysis.matchData``.
    side: Optional[TeamSide] = None
    period: Optional[int] = Field(default=None, ge=1, le=MAX_PERIODS)
    receiver_track_id: Optional[str] = Field(default=None, alias="receiverTrackId", pattern=TRACK_ID)
    end_x_m: Optional[float] = Field(default=None, alias="endXM", ge=-10, le=200)
    end_y_m: Optional[float] = Field(default=None, alias="endYM", ge=-10, le=200)
    direction: Optional[PassDirection] = None
    outcome: Optional[EventOutcome] = None
    set_piece: Optional[SetPieceType] = Field(default=None, alias="setPiece")
    pressers: Optional[int] = Field(default=None, ge=1, le=11)
    detail_confidence: Optional[float] = Field(default=None, alias="detailConfidence", ge=0, le=1)

    @model_validator(mode="after")
    def _match_data(self) -> "Event":
        passed = self.kind == "pass"
        if not passed and (self.receiver_track_id is not None or self.direction is not None):
            raise ValueError("only a pass has a receiver or a direction")
        if not passed and (self.end_x_m is not None or self.end_y_m is not None):
            raise ValueError("only a pass has an end point")
        if (self.end_x_m is None) != (self.end_y_m is None):
            raise ValueError("an end point is both endXM and endYM, or neither")
        if self.outcome is not None:
            pass_outcome = self.outcome in PASS_OUTCOMES
            if passed and not pass_outcome:
                raise ValueError("a pass is complete or incomplete")
            if self.kind == "set_piece" and pass_outcome:
                raise ValueError("a set piece is retained, lost or shot")
            if not passed and self.kind != "set_piece":
                raise ValueError("only a pass or a set piece has an outcome")
        if (self.kind == "set_piece") != (self.set_piece is not None):
            raise ValueError("a set piece names its type, and only a set piece has one")
        if self.kind != "press" and self.pressers is not None:
            raise ValueError("only a press has pressers")
        if self.receiver_track_id is not None and self.outcome == "incomplete":
            raise ValueError("an incomplete pass has no receiver")
        if self.receiver_track_id is not None and self.receiver_track_id == self.track_id:
            raise ValueError("a pass is not to its own passer")
        if self.detail_confidence is not None and self.detail_confidence > self.confidence:
            raise ValueError("the detail is never more certain than the event")
        return self


class Period(_Strict):
    """A half / quarter in video time; ``source`` says whether the job was told or found the break."""

    index: int = Field(ge=1, le=MAX_PERIODS)
    start_ms: int = Field(alias="startMs", ge=0)
    end_ms: int = Field(alias="endMs", ge=1)
    source: PeriodSource
    confidence: float = Field(ge=0, le=1)

    @model_validator(mode="after")
    def _order(self) -> "Period":
        if self.end_ms <= self.start_ms:
            raise ValueError("a period ends after it starts")
        return self


class PeriodMetric(_Strict):
    """One per-player number for one period (1..n) or the whole match (0)."""

    track_id: str = Field(alias="trackId", pattern=TRACK_ID)
    period: int = Field(ge=0, le=MAX_PERIODS)
    metric: PeriodMetricKey
    value: float = Field(ge=0, le=100_000)
    confidence: float = Field(ge=0, le=1)


class PlayerMetric(_Strict):
    """One metric value for one track, with its confidence."""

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


class Path(_Strict):
    """Where a track (or the ball) was every ``step_ms`` from the start: flat x, y pairs in metres,
    a null pair while unseen. Positions only."""

    track_id: str = Field(alias="trackId", pattern=PATH_ID)
    step_ms: int = Field(alias="stepMs", ge=PATH_MIN_STEP_MS, le=PATH_MAX_STEP_MS)
    xy: list[Optional[float]] = Field(max_length=2 * PATH_MAX_POINTS)

    @model_validator(mode="after")
    def _pairs(self) -> "Path":
        if len(self.xy) % 2:
            raise ValueError("a path's xy comes in x, y pairs")
        for i in range(0, len(self.xy), 2):
            x, y = self.xy[i], self.xy[i + 1]
            if (x is None) != (y is None):
                raise ValueError("a path point is both null or both set")
            if x is not None and not (-10 <= x <= 200 and -10 <= y <= 200):
                raise ValueError("a path point is off the pitch bounds")
        return self


class Model(_Strict):
    """Which detector, tracker and version produced the result."""

    detector: str = Field(min_length=1, max_length=80)
    tracker: str = Field(min_length=1, max_length=80)
    version: str = Field(min_length=1, max_length=40)


class Pitch(_Strict):
    """The pitch size in metres."""

    length_m: float = Field(alias="lengthM", ge=10, le=150)
    width_m: float = Field(alias="widthM", ge=5, le=100)


class VideoResultV1(_Strict):
    """The analysis result (``result-v1``), field for field the TypeScript ``VideoResultV1``."""

    schema_version: Literal[1] = Field(alias="schemaVersion")
    # "cloudrun": the CPU Cloud Run job in GCP me-central1 (ADR 0073); "cloudrun-gpu": the GPU Cloud Run
    # job in the EU or its US fallback (ADR 0073 addendum); "batch" is the superseded GPU path.
    runner: Literal["fake", "rfdetr", "batch", "cloudrun", "cloudrun-gpu"]
    model: Model
    duration_s: int = Field(alias="durationS", ge=1, le=4 * 3600)
    fps: float = Field(ge=1, le=60)
    gpu_seconds: int = Field(alias="gpuSeconds", ge=0, le=24 * 3600)
    pitch: Pitch
    tracks: list[Track] = Field(max_length=80)
    events: list[Event] = Field(max_length=20_000)
    metrics: list[PlayerMetric] = Field(max_length=2_000)
    heatmaps: Optional[list[Heatmap]] = Field(default=None, max_length=80)
    paths: Optional[list[Path]] = Field(default=None, max_length=81)
    periods: Optional[list[Period]] = Field(default=None, max_length=MAX_PERIODS)
    period_metrics: Optional[list[PeriodMetric]] = Field(default=None, alias="periodMetrics", max_length=6_000)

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
        seen: set[str] = set()
        for p in self.paths or []:
            if p.track_id != "ball" and p.track_id not in ids:
                raise ValueError(f"path names unknown track {p.track_id}")
            if p.track_id in seen:
                raise ValueError(f"duplicate path {p.track_id}")
            seen.add(p.track_id)
            if len(p.xy) and (len(p.xy) // 2 - 1) * p.step_ms > self.duration_s * 1000:
                raise ValueError("a path runs past the end of the video")
        side = {t.track_id: t.team_side for t in self.tracks}
        periods = self.periods or []
        previous_end = 0
        for i, p in enumerate(periods):
            if p.index != i + 1:
                raise ValueError("periods are numbered 1, 2, 3 in order")
            if p.start_ms < previous_end:
                raise ValueError("periods do not overlap")
            if p.end_ms > self.duration_s * 1000:
                raise ValueError("a period runs past the end of the video")
            previous_end = p.end_ms
        for e in self.events:
            if e.period is not None and e.period > len(periods):
                raise ValueError(f"event names unknown period {e.period}")
            if e.receiver_track_id is not None:
                if e.receiver_track_id not in ids:
                    raise ValueError(f"pass names unknown receiver {e.receiver_track_id}")
                if e.track_id is not None and side[e.receiver_track_id] != side[e.track_id]:
                    raise ValueError("a pass is received by a team-mate")
            if e.side is not None and e.track_id is not None and side[e.track_id] != e.side:
                raise ValueError("an event's side is its track's side")
        seen_metrics: set[tuple[str, int, str]] = set()
        for m in self.period_metrics or []:
            if m.track_id not in ids:
                raise ValueError(f"period metric names unknown track {m.track_id}")
            if m.period > len(periods):
                raise ValueError(f"period metric names unknown period {m.period}")
            key = (m.track_id, m.period, m.metric)
            if key in seen_metrics:
                raise ValueError(f"duplicate period metric {key}")
            seen_metrics.add(key)
        return self

    def to_wire(self) -> dict:
        """The camelCase JSON the backend's zod schema reads."""
        out = self.model_dump(by_alias=True, mode="json")
        # zod's optional field takes no null: a result without heat maps leaves the key out.
        for key in ("heatmaps", "paths", "periods", "periodMetrics"):
            if out.get(key) is None:
                out.pop(key, None)
        for event in out["events"]:
            for key in EVENT_MATCH_DATA_FIELDS:
                if event.get(key) is None:
                    event.pop(key, None)
        return out


def validate_result(raw: dict) -> VideoResultV1:
    """Parse an untrusted result dict; raises ``pydantic.ValidationError`` when invalid."""
    return VideoResultV1.model_validate(raw)
