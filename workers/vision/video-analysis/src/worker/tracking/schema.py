"""The tracking job's spec and result (ADR 0080), mirrored by ``tracking.ts`` in the domain package.

Every model forbids extra fields: a spec naming an athlete, or a result carrying anything but track
ids, numbers and counts, is refused on both sides.
"""

from __future__ import annotations

from typing import Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, model_validator

from ..schema import EventKind, EventOutcome, PeriodMetricKey

SCHEMA_VERSION = 1
TRACK_ID = r"^t[0-9]{1,6}$"
STORE_ID = r"^(t[0-9]{1,6}|ball)$"
MAX_PERIODS = 8
MAX_KEEP = 60
MAX_DROP = 400
MAX_EVENTS = 3000
WINDOW_MS = 300_000

WindowMetricKey = Literal["distance_m", "high_speed_distance_m", "top_speed_mps", "sprints"]
NetworkMetricKey = Literal["passes_made", "passes_received", "partners", "betweenness"]
TeamMetricKey = Literal["tracks", "passes", "density", "reciprocity"]


class _Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True, populate_by_name=True)


# --- the spec --------------------------------------------------------------------------------------


class SpecPeriod(_Strict):
    index: int = Field(ge=1, le=MAX_PERIODS)
    start_ms: int = Field(alias="startMs", ge=0)
    end_ms: int = Field(alias="endMs", ge=1)


class SpecEvent(_Strict):
    """A reviewed event as the service keeps it: its kind, time, our track, a pass's receiver and outcome."""

    kind: EventKind
    t_ms: int = Field(alias="tMs", ge=0)
    track_id: Optional[str] = Field(default=None, alias="trackId", pattern=TRACK_ID)
    receiver_track_id: Optional[str] = Field(default=None, alias="receiverTrackId", pattern=TRACK_ID)
    outcome: Optional[EventOutcome] = None


class SpecSpeeds(_Strict):
    high_speed_mps: float = Field(default=5.5, alias="highSpeedMps", gt=0, le=15)
    sprint_mps: float = Field(default=5.5, alias="sprintMps", gt=0, le=15)
    sprint_min_s: float = Field(default=1.0, alias="sprintMinS", gt=0, le=10)
    involvement_radius_m: float = Field(default=2.0, alias="involvementRadiusM", gt=0, le=10)


class TrackingSpec(_Strict):
    """``recompute``: the numbers of ``keepTracks`` from the file; ``rewrite``: the file without ``dropTracks``.

    A recompute leaves the drop list out of everything it reads too. Track ids and numbers only."""

    job_id: str = Field(alias="jobId", min_length=1, max_length=64)
    op: Literal["recompute", "rewrite"]
    keep_tracks: list[str] = Field(default_factory=list, alias="keepTracks", max_length=MAX_KEEP)
    drop_tracks: list[str] = Field(default_factory=list, alias="dropTracks", max_length=MAX_DROP)
    periods: list[SpecPeriod] = Field(default_factory=list, max_length=MAX_PERIODS)
    events: list[SpecEvent] = Field(default_factory=list, max_length=MAX_EVENTS)
    speeds: SpecSpeeds = Field(default_factory=SpecSpeeds)
    window_ms: int = Field(default=WINDOW_MS, alias="windowMs", ge=60_000, le=900_000)

    @model_validator(mode="after")
    def _ids(self) -> "TrackingSpec":
        import re

        if any(not re.match(TRACK_ID, t) for t in self.keep_tracks):
            raise ValueError("keepTracks holds an id that is not a track")
        if any(not re.match(STORE_ID, t) for t in self.drop_tracks):
            raise ValueError("dropTracks holds an id that is not a track")
        if set(self.keep_tracks) & set(self.drop_tracks):
            raise ValueError("a track is both kept and dropped")
        if self.op == "rewrite" and not self.drop_tracks:
            raise ValueError("a rewrite names the tracks it drops")
        last = 0
        for i, p in enumerate(self.periods, start=1):
            if p.index != i or p.end_ms <= p.start_ms or p.start_ms < last:
                raise ValueError("periods are numbered in order and do not overlap")
            last = p.end_ms
        return self


# --- the result ------------------------------------------------------------------------------------


class FileOut(_Strict):
    rows: int = Field(ge=0)
    track_ids: list[str] = Field(alias="trackIds", max_length=MAX_DROP)
    bytes: int = Field(ge=0)
    sha256: str = Field(pattern=r"^[0-9a-f]{64}$")

    @model_validator(mode="after")
    def _ids(self) -> "FileOut":
        import re

        if any(not re.match(STORE_ID, t) for t in self.track_ids):
            raise ValueError("the file names an id that is not a track")
        if self.track_ids != sorted(set(self.track_ids)):
            raise ValueError("the file's track ids are sorted and unique")
        return self


class MetricOut(_Strict):
    track_id: str = Field(alias="trackId", pattern=TRACK_ID)
    period: int = Field(ge=0, le=MAX_PERIODS)
    metric: PeriodMetricKey
    value: float = Field(ge=0, le=100_000)
    confidence: float = Field(ge=0, le=1)


class WindowOut(_Strict):
    track_id: str = Field(alias="trackId", pattern=TRACK_ID)
    start_ms: int = Field(alias="startMs", ge=0, le=4 * 3600 * 1000)
    metric: WindowMetricKey
    value: float = Field(ge=0, le=100_000)
    confidence: float = Field(ge=0, le=1)


class PassEdgeOut(_Strict):
    from_track_id: str = Field(alias="fromTrackId", pattern=TRACK_ID)
    to_track_id: str = Field(alias="toTrackId", pattern=TRACK_ID)
    period: int = Field(ge=0, le=MAX_PERIODS)
    count: int = Field(ge=1, le=10_000)


class TogetherEdgeOut(_Strict):
    a_track_id: str = Field(alias="aTrackId", pattern=TRACK_ID)
    b_track_id: str = Field(alias="bTrackId", pattern=TRACK_ID)
    period: int = Field(ge=0, le=MAX_PERIODS)
    seconds: int = Field(ge=1, le=4 * 3600)

    @model_validator(mode="after")
    def _order(self) -> "TogetherEdgeOut":
        if not self.a_track_id < self.b_track_id:
            raise ValueError("a pair is written once, the smaller id first")
        return self


class NetworkOut(_Strict):
    track_id: str = Field(alias="trackId", pattern=TRACK_ID)
    period: int = Field(ge=0, le=MAX_PERIODS)
    metric: NetworkMetricKey
    value: float = Field(ge=0, le=100_000)


class TeamOut(_Strict):
    period: int = Field(ge=0, le=MAX_PERIODS)
    metric: TeamMetricKey
    value: float = Field(ge=0, le=100_000)


class TrackingResultV1(_Strict):
    schema_version: Literal[1] = Field(alias="schemaVersion")
    kind: Literal["tracking"]
    op: Literal["recompute", "rewrite"]
    runner: Optional[Literal["fake", "cloudrun"]] = None
    gpu_seconds: Optional[int] = Field(default=None, alias="gpuSeconds", ge=0)
    file: FileOut
    metrics: list[MetricOut] = Field(default_factory=list, max_length=20_000)
    windows: list[WindowOut] = Field(default_factory=list, max_length=20_000)
    pass_edges: list[PassEdgeOut] = Field(default_factory=list, alias="passEdges", max_length=20_000)
    together_edges: list[TogetherEdgeOut] = Field(default_factory=list, alias="togetherEdges", max_length=20_000)
    network: list[NetworkOut] = Field(default_factory=list, max_length=20_000)
    team: list[TeamOut] = Field(default_factory=list, max_length=200)
    dropped_tracks: list[str] = Field(default_factory=list, alias="droppedTracks", max_length=MAX_DROP)

    @model_validator(mode="after")
    def _shape(self) -> "TrackingResultV1":
        if self.op == "rewrite":
            if self.metrics or self.windows or self.pass_edges or self.together_edges or self.network or self.team:
                raise ValueError("a rewrite returns the new file only")
            if set(self.dropped_tracks) & set(self.file.track_ids):
                raise ValueError("the rewritten file still holds a dropped track")
        elif self.dropped_tracks:
            raise ValueError("a recompute drops nothing")
        return self

    def to_wire(self) -> dict:
        return self.model_dump(by_alias=True, exclude_none=True)


def validate_tracking_result(raw: dict) -> TrackingResultV1:
    return TrackingResultV1.model_validate(raw)
