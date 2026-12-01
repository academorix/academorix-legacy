"""Job spec in -> stages -> ``VideoResultV1`` JSON out.

    python -m worker.main --job job.json [--out result.json]

The job spec names the video only by its private object key (never a URL a person could open),
the pitch size, the analysis frame rate and the detector. ``detector: "fake"`` runs the scripted
pipeline; ``detector: "rf-detr"`` runs the real one (``worker/real.py``) over ``videoPath`` (a
local file the runner staged), with the weights from ``ACADEMORIX_RFDETR_WEIGHTS``. The other
detectors are refused with ``NotConfigured``. The worker never receives or returns an athlete id,
a name or a face: the squad is shirt numbers only.

Stages: frames -> detect -> track -> identity -> pitch -> events -> metrics.
"""

from __future__ import annotations

import argparse
import json
import sys
from typing import Literal, Optional

import numpy as np
from pydantic import BaseModel, ConfigDict, Field

from . import __version__
from .detectors.fake import AWAY_KIT, HOME_KIT, FakeDetector, FakeShirtReader
from .schema import SetPieceType, VideoResultV1
from .stages.detect import detect_all
from .stages.events import BallPath, PlayerPath, ball_events, sprint_events
from .stages.matchdata import (
    completed_only,
    event_wire,
    period_metrics_wire,
    periods_wire,
    run_match_data,
)
from .stages.frames import FrameSpec, NotConfigured, video_frames
from .stages.identity import identify
from .stages.metrics import player_metrics
from .stages.paths import result_paths
from .stages.pitch import apply_homography, fake_camera_homography
from .stages.track import track_all

# Planning figure (cbc6fc6270:docs/plans/video-phase-research-2026-11-12.md section 7): 1.5 GPU-minutes per
# match minute. The fake reports it so metering can be tested end to end; a real runner reports
# what AWS Batch measured.
FAKE_GPU_SECONDS_PER_VIDEO_SECOND = 1.5


class _Spec(BaseModel):
    model_config = ConfigDict(extra="forbid", populate_by_name=True, frozen=True)


class PitchSpec(_Spec):
    """The pitch size in metres."""

    length_m: float = Field(alias="lengthM", ge=10, le=150)
    width_m: float = Field(alias="widthM", ge=5, le=100)


class FrameSize(_Spec):
    """The video's frame size in pixels (the fake detector needs it)."""

    width: int = Field(ge=64, le=8192)
    height: int = Field(ge=64, le=8192)


class Speeds(_Spec):
    """The sport's thresholds (``sportVideo(key)`` in the domain package)."""

    high_speed_mps: float = Field(default=5.5, alias="highSpeedMps", gt=0, le=15)
    sprint_mps: float = Field(default=5.5, alias="sprintMps", gt=0, le=15)
    sprint_min_s: float = Field(default=1.0, alias="sprintMinS", gt=0, le=10)
    involvement_radius_m: float = Field(default=2.0, alias="involvementRadiusM", gt=0, le=10)


class HeatmapGrid(_Spec):
    """The heatmap grid: columns along the pitch length, rows along its width."""

    cols: int = Field(default=12, ge=2, le=24)
    rows: int = Field(default=8, ge=2, le=16)


class CalibrationPoint(_Spec):
    """A marked landmark: where it is in the video (shares of the frame) and on the pitch (m)."""

    u: float = Field(ge=0, le=1)
    v: float = Field(ge=0, le=1)
    x_m: float = Field(alias="xM", ge=-10, le=200)
    y_m: float = Field(alias="yM", ge=-10, le=200)


class PathsSpec(_Spec):
    """Sampled positions per track and the ball (``video.studioMoment`` on), one every step."""

    step_ms: int = Field(default=1000, alias="stepMs", ge=500, le=60_000)


class Calibration(_Spec):
    """The marked landmarks the pitch homography is computed from (4 to 12 points)."""

    points: list[CalibrationPoint] = Field(min_length=4, max_length=12)


class PeriodMark(_Spec):
    """A coach's mark of a half / quarter in video time (milliseconds from the start)."""

    start_ms: int = Field(alias="startMs", ge=0)
    end_ms: int = Field(alias="endMs", ge=1)


class PressSpec(_Spec):
    """Pressing (``sportMatchData(key).press``): who closes a ball carrier down, and for how long."""

    radius_m: float = Field(alias="radiusM", gt=0, le=30)
    min_s: float = Field(alias="minS", gt=0, le=30)
    min_pressers: int = Field(alias="minPressers", ge=1, le=11)


class SetPieceGeometrySpec(_Spec):
    penalty_mark_m: float = Field(alias="penaltyMarkM", gt=0, le=30)
    goal_area_depth_m: float = Field(alias="goalAreaDepthM", gt=0, le=30)
    goal_area_half_width_m: float = Field(alias="goalAreaHalfWidthM", gt=0, le=30)


class MatchDataSpec(_Spec):
    """Match data (``video.analysis.matchData``, ACA-2829): the service sends it only while the
    academy's flag is on. Periods come from the coach's marks, or the worker finds the breaks (and
    ``expectedPeriods``, the sport's usual count, only picks which breaks to keep); ``setPieces`` are
    the set pieces the sport looks for (none: none are searched); ``press`` the sport's pressing rule
    (absent: no press events). Numbers only: never an athlete id."""

    periods: Optional[list[PeriodMark]] = Field(default=None, max_length=8)
    expected_periods: int = Field(default=2, alias="expectedPeriods", ge=1, le=8)
    set_pieces: list[SetPieceType] = Field(default_factory=list, alias="setPieces", max_length=6)
    set_piece_geometry: Optional[SetPieceGeometrySpec] = Field(default=None, alias="setPieceGeometry")
    press: Optional[PressSpec] = None


class JobSpec(_Spec):
    """The analysis job the service hands the worker (``job-spec-v1``)."""

    job_id: str = Field(alias="jobId", min_length=1, max_length=64)
    object_key: str = Field(alias="objectKey", min_length=1, max_length=256)
    duration_s: Optional[int] = Field(default=None, alias="durationS", ge=1, le=4 * 3600)
    analysis_fps: float = Field(alias="analysisFps", ge=1, le=10)
    frame: Optional[FrameSize] = None
    pitch: PitchSpec
    detector: Literal["fake", "rf-detr", "rt-detr", "yolox"] = "fake"
    home_kit_rgb: Optional[tuple[int, int, int]] = Field(default=None, alias="homeKitRgb")
    # The real runner only: a local file the runner staged (deleted when the job ends).
    video_path: Optional[str] = Field(default=None, alias="videoPath", max_length=1024)
    speeds: Speeds = Field(default_factory=Speeds)
    heatmap: HeatmapGrid = Field(default_factory=HeatmapGrid)
    calibration: Optional[Calibration] = None
    # Shirt numbers of our squad (numbers only, never who wears them) and our side.
    squad_numbers: Optional[list[int]] = Field(default=None, alias="squadNumbers", max_length=60)
    our_side: Optional[Literal["home", "away"]] = Field(default=None, alias="ourSide")
    class_thresholds: Optional[dict[str, float]] = Field(default=None, alias="classThresholds")
    # Only while the academy's `video.studioMoment` flag is on (positions for Coach Studio).
    paths: Optional[PathsSpec] = None
    # Only while the academy's `video.analysis.matchData` flag is on (ACA-2829).
    match_data: Optional[MatchDataSpec] = Field(default=None, alias="matchData")
    # Only while the academy's `video.analysis.dataPlatform` flag is on and the job runs remotely
    # (ADR 0080): every track's positions are also written as the tracking file (Parquet).
    tracking_store: bool = Field(default=False, alias="trackingStore")


def _paths(tracks, h, total_frames: int):
    paths: list[PlayerPath] = []
    meta = []
    for t in tracks:
        obs = t.observations
        frames = np.array([o.frame.index for o in obs], dtype=int)
        px = np.array([o.detection.foot_point for o in obs], dtype=float)
        xy = apply_homography(h, px)
        meta.append((t, frames, xy))
    order = {"home": 0, "away": 1, "unknown": 2}
    role_order = {"goalkeeper": 0, "player": 1, "referee": 2}
    meta.sort(
        key=lambda m: (
            order[m[0].team_side],
            role_order[m[0].role],
            m[0].shirt_number if m[0].shirt_number is not None else 999,
            int(m[1][0]),
        )
    )
    numbered = []
    for i, (t, frames, xy) in enumerate(meta, start=1):
        tid = f"t{i}"
        coverage = min(1.0, len(frames) / max(1, total_frames))
        paths.append(PlayerPath(tid, t.team_side, frames, xy, coverage))
        numbered.append((tid, t, frames, xy))
    return paths, numbered


def write_tracking_file(spec: JobSpec, numbered, ball_frames, ball_xy, total_frames: int, duration_ms: int, sink: Optional[str]) -> None:
    """The tracking file (ADR 0080), only when the job asked for it and the caller gave a path."""
    if not spec.tracking_store or not sink:
        return
    from .tracking.store import TrackingMeta, from_run, write_tracking

    meta = TrackingMeta(
        fps=float(spec.analysis_fps),
        total_frames=int(total_frames),
        duration_ms=int(duration_ms),
        pitch_length_m=float(spec.pitch.length_m),
        pitch_width_m=float(spec.pitch.width_m),
    )
    write_tracking(from_run(numbered, ball_frames, ball_xy, meta), sink)


def run_job(
    raw_spec: dict,
    report=None,
    weights_path: Optional[str] = None,
    boxes_sink: Optional[dict] = None,
    tracking_sink: Optional[str] = None,
) -> dict:
    """One analysis. With ``boxes_sink`` the run also leaves every person box it saw there
    (``boxes_sink["boxes"]``, ``TrackBoxes`` wire): a clip job's re-run on the Doha CPU job. With
    ``tracking_sink`` and ``trackingStore`` in the spec, every track's positions are written there as
    the tracking file (Parquet, ADR 0080)."""
    spec = JobSpec.model_validate(raw_spec)
    if spec.detector == "rf-detr":
        if not spec.video_path:
            raise NotConfigured("the rf-detr detector needs a staged local video (videoPath)")
        from .real import run_real

        return run_real(
            spec,
            weights_path=weights_path,
            report=report,
            boxes_sink=boxes_sink,
            tracking_sink=tracking_sink,
        )
    if spec.detector != "fake":
        raise NotConfigured(f"detector {spec.detector!r} is not configured (ADR 0042)")
    if spec.frame is None or spec.duration_s is None:
        raise ValueError("the fake detector needs frame and durationS")
    fs = FrameSpec(spec.duration_s, spec.analysis_fps, spec.frame.width, spec.frame.height)
    length, width = spec.pitch.length_m, spec.pitch.width_m
    detector = FakeDetector(length, width)
    reader = FakeShirtReader(length, width)

    frames = list(video_frames(fs, "fake"))
    per_frame = detect_all(detector, frames)
    px_per_m = spec.frame.width / length
    tracked = track_all(per_frame, px_per_m, spec.analysis_fps)
    identified = identify(
        tracked.people,
        reader,
        tuple(spec.home_kit_rgb) if spec.home_kit_rgb else HOME_KIT,
        min_frames=max(5, int(0.01 * tracked.total_frames)),
    )
    h = fake_camera_homography(spec.frame.width, spec.frame.height, length, width)
    paths, numbered = _paths(identified, h, tracked.total_frames)
    if boxes_sink is not None:
        from .clips import boxes_for_run

        boxes_sink["boxes"] = boxes_for_run(
            numbered,
            tracked.people,
            [],
            spec.frame.width,
            spec.frame.height,
            int(round(1000 / spec.analysis_fps)),
        ).to_wire()

    ball_frames = np.array([o.frame.index for o in tracked.ball], dtype=int)
    ball_xy = apply_homography(h, np.array([o.detection.foot_point for o in tracked.ball], dtype=float))
    ball_xy[:, 1] -= 0.15  # the ball box's foot point is its bottom edge; use the centre
    outfield = [p for p, (_tid, t, _f, _xy) in zip(paths, numbered) if t.role != "referee"]
    ball_path = BallPath(ball_frames, ball_xy)
    write_tracking_file(
        spec, numbered, ball_frames, ball_xy, tracked.total_frames, spec.duration_s * 1000, tracking_sink
    )
    match_data = spec.match_data
    events = []
    for p in outfield:
        events.extend(sprint_events(p, spec.analysis_fps))
    events.extend(
        ball_events(outfield, ball_path, spec.analysis_fps, length, width, detail=match_data is not None)
    )
    events.sort(key=lambda e: (e.t_ms, e.kind, e.track_id or ""))
    matched = None
    if match_data is not None:
        matched = run_match_data(
            match_data,
            outfield,
            ball_path,
            {tid: t.role for tid, t, _f, _xy in numbered},
            events,
            spec.analysis_fps,
            length,
            width,
            spec.duration_s * 1000,
            spec.speeds.high_speed_mps,
            spec.speeds.involvement_radius_m,
        )
        events = matched.events

    metrics = []
    for p in outfield:
        metrics.extend(player_metrics(p, completed_only(events), spec.analysis_fps))

    result = {
        "schemaVersion": 1,
        "runner": "fake",
        "model": {"detector": detector.name, "tracker": "greedy-iou-v1", "version": __version__},
        "durationS": spec.duration_s,
        "fps": spec.analysis_fps,
        "gpuSeconds": int(round(spec.duration_s * FAKE_GPU_SECONDS_PER_VIDEO_SECOND)),
        "pitch": {"lengthM": length, "widthM": width},
        "tracks": [
            {
                "trackId": tid,
                "teamSide": t.team_side,
                "role": t.role,
                "shirtNumber": t.shirt_number,
                "shirtNumberConfidence": round(t.shirt_number_confidence, 2),
                "framesSeen": int(len(f)),
                "avgXM": round(float(xy[:, 0].mean()), 2),
                "avgYM": round(float(xy[:, 1].mean()), 2),
            }
            for tid, t, f, xy in numbered
        ],
        "events": [event_wire(e) for e in events],
        "metrics": [
            {"trackId": m.track_id, "metric": m.metric, "value": m.value, "confidence": m.confidence}
            for m in metrics
        ],
    }
    if spec.paths is not None:
        result["paths"] = result_paths(
            [(tid, f, xy) for tid, _t, f, xy in numbered],
            ball_frames,
            ball_xy,
            spec.analysis_fps,
            spec.paths.step_ms,
            spec.duration_s,
        )
    if matched is not None:
        result["periods"] = periods_wire(matched.periods)
        result["periodMetrics"] = period_metrics_wire(matched.metrics)
    # The result is checked against the shared schema before it leaves the worker.
    return VideoResultV1.model_validate(result).to_wire()


def cli(argv: Optional[list[str]] = None) -> int:
    """Run one analysis job from a job spec file and write the result JSON; returns the exit code."""
    ap = argparse.ArgumentParser(description="Academorix video analysis worker")
    ap.add_argument("--job", required=True, help="path to the job spec JSON")
    ap.add_argument("--out", help="where to write the result JSON (default: stdout)")
    ap.add_argument("--report", help="where to write the run report JSON (real runner: speed, detections, tracking)")
    ap.add_argument(
        "--boxes-out",
        help="where to write every person box the run saw (TrackBoxes JSON, for the clip step)",
    )
    ap.add_argument(
        "--tracking-out",
        help="where to write the tracking file (Parquet) when the spec asks for it (ADR 0080)",
    )
    args = ap.parse_args(argv)
    with open(args.job, encoding="utf-8") as fh:
        spec = json.load(fh)
    report = None
    if args.report:
        from .real import RunReport

        report = RunReport()
    sink: Optional[dict] = {} if args.boxes_out else None
    try:
        result = run_job(spec, report=report, boxes_sink=sink, tracking_sink=args.tracking_out)
    except NotConfigured as e:
        print(f"not configured: {e}", file=sys.stderr)
        return 3
    if args.boxes_out and sink is not None:
        with open(args.boxes_out, "w", encoding="utf-8") as fh:
            json.dump(sink.get("boxes") or {}, fh, separators=(",", ":"))
    if report is not None:
        with open(args.report, "w", encoding="utf-8") as fh:
            fh.write(json.dumps(report.as_dict(), indent=2) + "\n")
    text = json.dumps(result, indent=2, ensure_ascii=False) + "\n"
    if args.out:
        with open(args.out, "w", encoding="utf-8") as fh:
            fh.write(text)
    else:
        sys.stdout.write(text)
    return 0


if __name__ == "__main__":
    raise SystemExit(cli())


__all__ = ["run_job", "cli", "JobSpec", "AWAY_KIT", "write_tracking_file"]
