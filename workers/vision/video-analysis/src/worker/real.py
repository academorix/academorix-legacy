"""The real pipeline (runner "rfdetr"): a local video in, ``VideoResultV1`` out, plus a run report.

frames (ffmpeg pipe) -> detect (RF-DETR with the register's weights, by default the generic COCO
checkpoint: person -> player, sports ball -> ball; ``detectors/weights.py``, ADR 0073; per-class
thresholds) + kit colour -> track (supervision
ByteTrack) -> shirt numbers (PaddleOCR on the shirt area, about once a second per track) -> team
(kit colour k-means over outfield players) -> pitch (the venue calibration's homography) -> events
and stats (the sport's thresholds from the job spec) -> result.

The ball (ACA-855): the full-frame pass misses it in many frames (a few pixels wide after the model's
resize), so a frame with no ball is read again in full-resolution tiles (``detectors/ball_pass.py``)
and a ball tracker (``stages/ball_track.py``) keeps one consistent path and fills gaps of up to a
second before the ``BallPath`` is built. The run report counts each source.

What never happens here: a frame or crop written to disk or returned, a face looked at, an
appearance embedding, an athlete id or name. Frames live while the stages look at them.

Heavy libraries (torch, rfdetr, supervision, paddleocr, cv2) are imported inside the functions,
so the fake path and its tests run without them.
"""

from __future__ import annotations

import statistics
import time
from collections import Counter, defaultdict
from dataclasses import dataclass, field
from typing import Optional

import numpy as np

from . import __version__
from .detectors.ball_pass import tile_grid, tiles_near, wants_tiled_pass
from .detectors.base import Detection, Frame
from .stages.events import BallPath, PlayerPath, ball_events, goal_save_events, sprint_events
from .stages.ball_track import BallTracker
from .stages.frames import ffmpeg_frames, probe_video
from .stages.paths import result_paths
from .stages.identity import IdentifiedTrack, identify, kmeans2_farthest
from .stages.matchdata import (
    completed_only,
    event_wire,
    period_metrics_wire,
    periods_wire,
    run_match_data,
)
from .stages.metrics import goal_save_metrics, player_metrics
from .stages.pitch import apply_homography, fake_camera_homography, homography_from_calibration
from .stages.stats import heatmap, involvements, minutes_on_pitch, smooth_path
from .stages.track import Observation, RawTrack

# Without a venue calibration the worker assumes the frame shows the whole pitch, which is wrong
# for almost every real camera: every confidence is halved so no number reaches a family (0.7).
UNCALIBRATED_CONFIDENCE = 0.5
# OCR at most this often per track (seconds), and only on boxes tall enough to hold a number.
OCR_EVERY_S = 1.0
OCR_MAX_PER_TRACK = 40
PEOPLE = ("player", "goalkeeper", "referee")
MAX_TRACKS = 80


@dataclass
class RunReport:
    """How the run went: speed, detections, tracking stability. Numbers only."""

    device: str = ""
    # The detector backend (``detectors/backends.py``: torch, onnx, onnx-int8, openvino).
    backend: str = ""
    # The detector weights' register key (``detectors/weights.py``), so a measurement names them.
    weights: str = ""
    frames: int = 0
    analysis_fps: float = 0.0
    video_width: int = 0
    video_height: int = 0
    duration_s: float = 0.0
    wall_s: float = 0.0
    # Building the detector: weights check, model load and, for an exported backend, the export.
    prepare_s: float = 0.0
    # Decoding frames (ffmpeg, read while the stages run).
    decode_s: float = 0.0
    detect_s: float = 0.0
    track_s: float = 0.0
    ocr_s: float = 0.0
    ocr_reads: int = 0
    ocr_numbers: int = 0
    # The ball (ACA-855): time in the tiled pass, frames it ran on, and the path's fixes by source.
    ball_tiled_s: float = 0.0
    ball_tiled_frames: int = 0
    ball_fixes: dict[str, int] = field(default_factory=dict)
    detections: dict[str, int] = field(default_factory=dict)
    tracks_total: int = 0
    tracks_kept: int = 0
    mean_track_s: float = 0.0
    median_people_per_frame: float = 0.0
    tracks_per_person: float = 0.0
    calibrated: bool = False

    def as_dict(self) -> dict:
        """The run report as JSON (rates and times rounded)."""
        frames = max(1, self.frames)
        return {
            "device": self.device,
            "backend": self.backend,
            "weights": self.weights,
            "frames": self.frames,
            "analysisFps": self.analysis_fps,
            "video": {"width": self.video_width, "height": self.video_height, "durationS": round(self.duration_s, 2)},
            "wallS": round(self.wall_s, 2),
            "framesPerSecond": round(self.frames / self.wall_s, 2) if self.wall_s else None,
            "detectFramesPerSecond": round(self.frames / self.detect_s, 2) if self.detect_s else None,
            "decodeFramesPerSecond": round(self.frames / self.decode_s, 2) if self.decode_s else None,
            "secondsPerVideoSecond": round(self.wall_s / self.duration_s, 2) if self.duration_s else None,
            "stageSeconds": {
                "prepare": round(self.prepare_s, 2),
                "decode": round(self.decode_s, 2),
                "detect": round(self.detect_s, 2),
                "track": round(self.track_s, 2),
                "ocr": round(self.ocr_s, 2),
            },
            "detections": self.detections,
            "detectionsPerFrame": {k: round(v / frames, 2) for k, v in self.detections.items()},
            "ocr": {"reads": self.ocr_reads, "numbers": self.ocr_numbers},
            # Ball path fixes by source: full-frame ``detected``, ``tiled`` pass, ``filled`` gaps.
            "ball": {
                "tiledFrames": self.ball_tiled_frames,
                "tiledS": round(self.ball_tiled_s, 2),
                "fixes": self.ball_fixes,
                "framesWithBall": round(sum(self.ball_fixes.values()) / frames, 3),
            },
            "tracking": {
                "tracksTotal": self.tracks_total,
                "tracksKept": self.tracks_kept,
                "meanTrackS": round(self.mean_track_s, 2),
                "medianPeoplePerFrame": self.median_people_per_frame,
                # 1.0 = one track per person seen; higher = tracks break up (lower stability).
                "tracksPerPerson": round(self.tracks_per_person, 2),
            },
            "calibrated": self.calibrated,
        }


def _timed_frames(frames, rep: "RunReport"):
    """Yield the decoder's frames, adding the time spent waiting for each to ``rep.decode_s``."""
    it = iter(frames)
    while True:
        a = time.perf_counter()
        try:
            frame = next(it)
        except StopIteration:
            return
        finally:
            rep.decode_s += time.perf_counter() - a
        yield frame


def _sv_detections(dets: list[Detection]):
    import supervision as sv

    if not dets:
        return sv.Detections.empty()
    return sv.Detections(
        xyxy=np.array([d.box for d in dets], dtype=float),
        confidence=np.array([d.score for d in dets], dtype=float),
        class_id=np.arange(len(dets), dtype=int),  # index back into ``dets``
    )


def _assign_goalkeepers(tracks: list[IdentifiedTrack], xy_of, length_m: float) -> None:
    """A goalkeeper joins the team defending the half they stand in (by the teams' mean x)."""
    side_x: dict[str, list[float]] = defaultdict(list)
    for t in tracks:
        if t.role == "player" and t.team_side in ("home", "away"):
            side_x[t.team_side].append(float(xy_of(t)[:, 0].mean()))
    if len(side_x) < 2:
        return
    left = min(side_x, key=lambda s: statistics.mean(side_x[s]))
    right = "away" if left == "home" else "home"
    for t in tracks:
        if t.role == "goalkeeper":
            t.team_side = left if float(xy_of(t)[:, 0].mean()) < length_m / 2 else right


def keep_squad_numbers(
    tracks: list[IdentifiedTrack], squad_numbers: Optional[list[int]], our_side: Optional[str]
) -> None:
    """Our side keeps only the numbers the service listed: its CONSENTED players' (numbers, never
    who wears them). An empty list means nobody on our side may be identified, so every number of
    ours is dropped; no list at all (the scripted fake's spec) leaves them as read."""
    if squad_numbers is None or not our_side:
        return
    squad = set(squad_numbers)
    for t in tracks:
        if t.team_side == our_side and t.shirt_number is not None and t.shirt_number not in squad:
            t.shirt_number, t.shirt_number_confidence = None, 0.0


def derive_events_and_numbers(
    spec,
    outfield: list[PlayerPath],
    roles: dict[str, str],
    ball_path: BallPath,
    fps: float,
    length: float,
    width: float,
    duration_ms: int,
):
    """The events, the per-player numbers and, with a ``matchData`` spec, the match data, from a run's
    paths and ball. The pure half of ``run_real``: no detector, no video, so it is tested on its own.

    Returns ``(events, metrics, matched)``: the events (sprints, passes, possession, shots, goals and
    saves, then with match data also the press and set-piece events and every event's side and
    period), ``(track, metric, value, confidence)`` tuples (before the uncalibrated factor) and the
    ``MatchData`` (periods and the numbers per period) or None.
    """
    speeds = spec.speeds
    match_data = getattr(spec, "match_data", None)
    events = []
    for p in outfield:
        events.extend(sprint_events(p, fps, speeds.sprint_mps, speeds.sprint_min_s))
    events.extend(
        ball_events(outfield, ball_path, fps, length, width, speeds.involvement_radius_m, detail=match_data is not None)
    )
    # Goals and saves (G-10): guesses below the family floor, for the coach to confirm.
    events.extend(goal_save_events(outfield, ball_path, fps, length, width, roles, speeds.involvement_radius_m))
    events = [e for e in events if e.t_ms <= duration_ms]
    events.sort(key=lambda e: (e.t_ms, e.kind, e.track_id or ""))
    # Match data (``video.analysis.matchData``): periods, sides, pass detail, press, set pieces and the
    # numbers per period, from the same paths, ball and events.
    matched = None
    if match_data is not None:
        matched = run_match_data(
            match_data,
            outfield,
            ball_path,
            roles,
            events,
            fps,
            length,
            width,
            duration_ms,
            speeds.high_speed_mps,
            speeds.involvement_radius_m,
        )
        events = [e for e in matched.events if e.t_ms <= duration_ms]
    inv = involvements(outfield, ball_path, speeds.involvement_radius_m)

    metrics = []
    for p in outfield:
        for m in [*player_metrics(p, completed_only(events), fps, speeds.high_speed_mps), *goal_save_metrics(p, events)]:
            metrics.append((m.track_id, m.metric, m.value, m.confidence))
        conf = round(0.92 * p.coverage, 2)
        metrics.append((p.track_id, "minutes_on_pitch", round(minutes_on_pitch(p, fps), 2), conf))
        metrics.append((p.track_id, "involvements", float(inv.get(p.track_id, 0)), round(conf * 0.9, 2)))
    return events, metrics, matched


def run_real(
    spec,
    *,
    weights_path: Optional[str] = None,
    report: Optional[RunReport] = None,
    boxes_sink: Optional[dict] = None,
    tracking_sink: Optional[str] = None,
    ball_recall: bool = True,
) -> dict:
    """Run the real pipeline over ``spec.video_path``; returns the result (wire dict). With
    ``tracking_sink`` and ``trackingStore`` in the spec, the tracking file is written there (ADR 0080).
    ``ball_recall`` switches the tiled ball pass (ACA-855) off for a measurement against the plain pass."""
    import supervision as sv

    from .detectors.ocr import PaddleShirtReader, PrecomputedReader, number_crop
    from .detectors.backends import configured_backend
    from .detectors.rfdetr import RfDetrDetector
    from .detectors.weights import configured_record
    from .schema import VideoResultV1

    rep = report or RunReport()
    t0 = time.perf_counter()
    info = probe_video(spec.video_path)
    fps = float(spec.analysis_fps)
    length = spec.pitch.length_m
    width = spec.pitch.width_m
    speeds = spec.speeds
    # Only shipped weights produce a result (the football fine-tune is refused here, ADR 0073).
    record = configured_record()
    backend = configured_backend()
    a = time.perf_counter()
    detector = RfDetrDetector(
        weights_path=weights_path, thresholds=spec.class_thresholds, record=record, backend=backend
    )
    rep.prepare_s = time.perf_counter() - a
    reader = PaddleShirtReader()
    tracker = sv.ByteTrack(
        track_activation_threshold=0.25,
        lost_track_buffer=int(round(fps * 2)),
        minimum_matching_threshold=0.8,
        frame_rate=int(round(fps)),
        minimum_consecutive_frames=2,
    )
    rep.device = detector.device
    rep.backend = detector.backend
    rep.weights = record.key
    rep.analysis_fps = fps
    rep.duration_s = info.duration_s

    tracks: dict[int, RawTrack] = {}
    kits: dict[int, list[tuple[int, int, int]]] = defaultdict(list)
    classes: dict[int, Counter] = defaultdict(Counter)
    last_ocr: dict[int, int] = {}
    ocr_count: Counter = Counter()
    reads: dict[tuple[int, tuple[float, float, float, float]], tuple[int, float]] = {}
    ball_tracker: Optional[BallTracker] = None
    ball_tiles: list = []
    det_counts: Counter = Counter()
    people_per_frame: list[int] = []
    # Person boxes no track took (t_ms, box): always blurred by a clip step (boxes_sink only).
    untracked: list[tuple[int, tuple[float, float, float, float]]] = []
    frame_w = frame_h = 0
    n = 0
    for frame in _timed_frames(ffmpeg_frames(spec.video_path, fps, info), rep):
        frame_w, frame_h = frame.width, frame.height
        n += 1
        a = time.perf_counter()
        dets = list(detector.detect(frame))
        rep.detect_s += time.perf_counter() - a
        det_counts.update(d.cls for d in dets)
        balls = [d for d in dets if d.cls == "ball"]
        if ball_tracker is None:
            ball_tracker = BallTracker(fps, frame.width)
            ball_tiles = tile_grid(frame.width, frame.height)
        tiled = False
        if ball_recall and wants_tiled_pass(
            len(balls), frame.index, ball_tracker.has_recent_ball(frame.index), rep.ball_tiled_s, rep.detect_s
        ):
            window = ball_tracker.search_window(frame.index)
            tiles = tiles_near(ball_tiles, window[0], window[1]) if window else ball_tiles
            a = time.perf_counter()
            balls = list(detector.detect_ball_tiles(frame, tiles))
            rep.ball_tiled_s += time.perf_counter() - a
            rep.ball_tiled_frames += 1
            tiled = True
        ball_tracker.update(frame.index, frame.t_ms, balls, tiled=tiled)
        people = [d for d in dets if d.cls in PEOPLE]
        people_per_frame.append(len(people))
        a = time.perf_counter()
        tracked = tracker.update_with_detections(_sv_detections(people))
        rep.track_s += time.perf_counter() - a
        light = Frame(frame.index, frame.t_ms, frame.width, frame.height)
        if boxes_sink is not None:
            taken = {int(i) for i in tracked.class_id}
            untracked.extend((frame.t_ms, d.box) for i, d in enumerate(people) if i not in taken)
        for idx, tid in zip(tracked.class_id, tracked.tracker_id):
            d = people[int(idx)]
            tid = int(tid)
            t = tracks.get(tid)
            if t is None:
                t = tracks[tid] = RawTrack(key=tid, cls=d.cls, kit_rgb=None)
            t.observations.append(Observation(light, d))
            classes[tid][d.cls] += 1
            if d.kit_rgb is not None:
                kits[tid].append(d.kit_rgb)
            # OCR at a low rate per track, on the shirt area only, while the frame is in memory.
            due = frame.index - last_ocr.get(tid, -(10**9)) >= OCR_EVERY_S * fps
            if d.cls != "referee" and due and ocr_count[tid] < OCR_MAX_PER_TRACK:
                crop = number_crop(frame.pixels, d.box)  # type: ignore[arg-type]
                if crop is not None:
                    a = time.perf_counter()
                    num, conf = reader.read_crop(crop)
                    rep.ocr_s += time.perf_counter() - a
                    del crop
                    last_ocr[tid] = frame.index
                    ocr_count[tid] += 1
                    if num is not None:
                        reads[(frame.index, d.box)] = (num, conf)
        del frame  # the pixels go with it
    rep.frames = n
    rep.video_width, rep.video_height = frame_w, frame_h
    rep.detections = {c: int(det_counts.get(c, 0)) for c in ("ball", "goalkeeper", "player", "referee")}
    # The ball path: tracked fixes (full-frame, tiled, gap-filled), as the observations BallPath reads.
    ball: list[Observation] = []
    if ball_tracker is not None:
        rep.ball_fixes = ball_tracker.counts()
        ball = [
            Observation(Frame(f.frame_index, f.t_ms, frame_w, frame_h), f.as_detection()) for f in ball_tracker.fixes
        ]
    rep.ocr_reads = reader.reads
    rep.ocr_numbers = len(reads)
    if n == 0:
        raise ValueError("no frames decoded")

    for tid, t in tracks.items():
        t.cls = classes[tid].most_common(1)[0][0]
        if kits[tid]:
            t.kit_rgb = tuple(int(v) for v in np.median(np.array(kits[tid]), axis=0))  # type: ignore[assignment]
    raw = sorted(tracks.values(), key=lambda t: t.key)
    min_frames = max(3, int(round(fps * 1.0)))
    rep.tracks_total = len(raw)
    identified = identify(
        raw,
        PrecomputedReader(reads),
        tuple(spec.home_kit_rgb) if spec.home_kit_rgb else None,
        min_frames=min_frames,
        cluster=kmeans2_farthest,
        team_roles=("player",),
    )
    keep_squad_numbers(identified, spec.squad_numbers, spec.our_side)

    calibrated = bool(spec.calibration and spec.calibration.points)
    rep.calibrated = calibrated
    if calibrated:
        h = homography_from_calibration(
            [(p.u, p.v, p.x_m, p.y_m) for p in spec.calibration.points], frame_w, frame_h
        )
    else:
        h = fake_camera_homography(frame_w, frame_h, length, width)

    def xy_of(t: IdentifiedTrack) -> np.ndarray:
        px = np.array([o.detection.foot_point for o in t.observations], dtype=float)
        return apply_homography(h, px)

    _assign_goalkeepers(identified, xy_of, length)
    # The result holds at most MAX_TRACKS tracks: the longest ones (short fragments carry little).
    if len(identified) > MAX_TRACKS:
        identified = sorted(identified, key=lambda t: -len(t.observations))[:MAX_TRACKS]
    rep.tracks_kept = len(identified)
    if identified:
        lengths = [len(t.observations) / fps for t in identified]
        rep.mean_track_s = float(statistics.mean(lengths))
    rep.median_people_per_frame = float(statistics.median(people_per_frame)) if people_per_frame else 0.0
    rep.tracks_per_person = rep.tracks_kept / rep.median_people_per_frame if rep.median_people_per_frame else 0.0

    # Same ordering and ids as the fake path (main._paths), then smoothing for real boxes.
    from .main import _paths

    paths, numbered = _paths(identified, h, n)
    paths = [smooth_path(p, fps) for p in paths]
    numbered = [(tid, t, f, p.xy) for (tid, t, f, _xy), p in zip(numbered, paths)]
    if boxes_sink is not None:
        from .clips import boxes_for_run

        boxes_sink["boxes"] = boxes_for_run(
            numbered, raw, untracked, frame_w, frame_h, int(round(1000 / fps))
        ).to_wire()
    scale = 1.0 if calibrated else UNCALIBRATED_CONFIDENCE

    ball_frames = np.array([o.frame.index for o in ball], dtype=int)
    ball_xy = (
        apply_homography(h, np.array([((o.detection.box[0] + o.detection.box[2]) / 2, (o.detection.box[1] + o.detection.box[3]) / 2) for o in ball], dtype=float))
        if ball
        else np.zeros((0, 2))
    )
    ball_path = BallPath(ball_frames, ball_xy)
    outfield = [p for p, (_tid, t, _f, _xy) in zip(paths, numbered) if t.role != "referee"]
    roles = {tid: t.role for tid, t, _f, _xy in numbered}
    duration_ms = int(info.duration_s * 1000)
    # The positions the numbers below are measured from (smoothed), so a recompute gives the same.
    from .main import write_tracking_file

    write_tracking_file(spec, numbered, ball_frames, ball_xy, n, duration_ms, tracking_sink)
    events, metrics, matched = derive_events_and_numbers(
        spec, outfield, roles, ball_path, fps, length, width, duration_ms
    )
    heatmaps = [heatmap(p, length, width, spec.heatmap.cols, spec.heatmap.rows) for p in outfield]

    detector.close()
    rep.wall_s = time.perf_counter() - t0
    result = {
        "schemaVersion": 1,
        "runner": "rfdetr",
        "model": {"detector": detector.name, "tracker": "bytetrack-supervision", "version": __version__},
        "durationS": max(1, int(round(info.duration_s))),
        "fps": fps,
        "gpuSeconds": int(round(rep.wall_s)),
        "pitch": {"lengthM": length, "widthM": width},
        "tracks": [
            {
                "trackId": tid,
                "teamSide": t.team_side,
                "role": t.role,
                "shirtNumber": t.shirt_number,
                "shirtNumberConfidence": round(t.shirt_number_confidence, 2),
                "framesSeen": int(len(f)),
                "avgXM": round(float(np.clip(xy[:, 0].mean(), -10, 200)), 2),
                "avgYM": round(float(np.clip(xy[:, 1].mean(), -10, 200)), 2),
            }
            for tid, t, f, xy in numbered
        ],
        "events": [event_wire(e, scale) for e in events],
        "metrics": [
            {"trackId": tid, "metric": k, "value": float(min(max(v, 0.0), 100_000.0)), "confidence": round(c * scale, 2)}
            for tid, k, v, c in metrics
        ],
        "heatmaps": [{"trackId": hm.track_id, "cols": hm.cols, "rows": hm.rows, "cells": hm.cells} for hm in heatmaps],
    }
    if matched is not None:
        result["periods"] = periods_wire(matched.periods)
        result["periodMetrics"] = period_metrics_wire(matched.metrics, scale)
    if getattr(spec, "paths", None) is not None:
        result["paths"] = result_paths(
            [(tid, f, xy) for tid, _t, f, xy in numbered],
            ball_frames,
            ball_xy,
            fps,
            spec.paths.step_ms,
            min(info.duration_s, float(result["durationS"])),
        )
    return VideoResultV1.model_validate(result).to_wire()
