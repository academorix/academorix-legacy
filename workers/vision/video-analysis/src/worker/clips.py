"""Highlight clip step (``video.highlights``): blurred clips around one player's moments, one reel.

Input: a ``HighlightJobSpecV1`` (the pydantic mirror of
``packages/academorix/domain/src/core/video/highlights.ts``), the private raw video (a local path
inside the job), and the person boxes the tracking stage produced for that video
(``TrackBoxes``: per sampled moment, each person's box and the track it was matched to, or none).
The step never receives an athlete id or a name: only clip windows and the track ids to keep.

Rules (fail closed):

- Everyone whose box is not on the reel's keep list is blurred: the other team, the referee,
  unconfirmed tracks and people the tracker matched to no track.
- A sampled moment inside a clip with no box data at all is blurred as a whole picture.
- Boxes are padded (``padRatio``) and each track's boxes are joined over short buckets, so a
  moving child stays covered between samples.
- Audio is dropped (voices and names on the touchline can identify a child).
- The result is checked against the spec before it leaves the step: anyone left visible who was
  not kept, or the featured player blurred, makes the whole result invalid.

ffmpeg runs as a subprocess (the image's ffmpeg is a GPL build, ADR 0073; never linked or
distributed). Encoders: ``libopenh264`` (BSD) or ``h264_nvenc`` on the GPU, else ffmpeg's own
``mpeg4``; never ``libx264`` / ``libx265``.
Frames are never written anywhere but ffmpeg's own pipeline; the outputs are the blurred MP4s.
"""

from __future__ import annotations

import os
import shutil
import subprocess
import tempfile
from dataclasses import dataclass, field
from pathlib import Path
from typing import Iterable, Literal, Optional, Sequence

from pydantic import BaseModel, ConfigDict, Field, model_validator

SCHEMA_VERSION = 1
TRACK_ID = r"^t[0-9]{1,6}$"
HighlightKind = Literal["goal", "save", "shot", "touch", "run"]

#: Encoders the clip step may use, in order of preference. GPL encoders are never listed.
ENCODERS: tuple[str, ...] = ("libopenh264", "h264_nvenc", "mpeg4")
FORBIDDEN_ENCODERS: tuple[str, ...] = ("libx264", "libx264rgb", "libx265")
#: A track's boxes are joined over buckets this long (ms): one blurred region per bucket.
BUCKET_MS = 1000
#: Blur strength (boxblur luma radius as a share of the region's shorter side, at least 8 px).
BLUR_SHARE = 0.35


class _Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True, populate_by_name=True)


# --- the contract (mirror of highlights.ts) ------------------------------------------------------


class ClipSpec(_Strict):
    """One clip to cut: its id, kind and time window (ms)."""

    clip_id: str = Field(alias="clipId", min_length=3, max_length=64)
    kind: HighlightKind
    start_ms: int = Field(alias="startMs", ge=0, le=4 * 3600 * 1000)
    end_ms: int = Field(alias="endMs", ge=0, le=4 * 3600 * 1000)

    @model_validator(mode="after")
    def _window(self) -> "ClipSpec":
        if self.end_ms <= self.start_ms:
            raise ValueError("a clip ends after it starts")
        return self


class ReelSpec(_Strict):
    """One reel: the featured track, the tracks left unblurred, and its clips."""

    reel_id: str = Field(alias="reelId", min_length=3, max_length=64)
    featured_track_id: str = Field(alias="featuredTrackId", pattern=TRACK_ID)
    keep_track_ids: list[str] = Field(alias="keepTrackIds", max_length=80)
    clips: list[ClipSpec] = Field(min_length=1, max_length=10)

    @model_validator(mode="after")
    def _featured_kept(self) -> "ReelSpec":
        if self.featured_track_id not in self.keep_track_ids:
            raise ValueError("the featured track is kept")
        return self


class BlurSpec(_Strict):
    """How the clips are blurred: by box, padded; frames without boxes are blurred whole."""

    mode: Literal["box"]
    pad_ratio: float = Field(alias="padRatio", ge=0, le=1)
    whole_picture_without_boxes: Literal[True] = Field(alias="wholePictureWithoutBoxes")


class HighlightJobSpecV1(_Strict):
    """The highlight job the service hands the clip step."""

    schema_version: Literal[1] = Field(alias="schemaVersion")
    job_id: str = Field(alias="jobId", min_length=3, max_length=64)
    object_key: str = Field(alias="objectKey", min_length=1, max_length=256)
    blur: BlurSpec
    reels: list[ReelSpec] = Field(min_length=1, max_length=40)


class ClipResult(_Strict):
    """One cut clip: its length, size and which tracks were blurred."""

    clip_id: str = Field(alias="clipId", min_length=3, max_length=64)
    duration_ms: int = Field(alias="durationMs", ge=0)
    size_bytes: int = Field(alias="sizeBytes", ge=1)
    blurred_track_ids: list[str] = Field(alias="blurredTrackIds", max_length=80)
    unblurred_track_ids: list[str] = Field(alias="unblurredTrackIds", max_length=80)
    untracked_blurred: int = Field(alias="untrackedBlurred", ge=0)
    whole_picture_blurs: int = Field(alias="wholePictureBlurs", ge=0)


class ReelResult(_Strict):
    """One written reel and its clips."""

    reel_id: str = Field(alias="reelId", min_length=3, max_length=64)
    duration_ms: int = Field(alias="durationMs", ge=0)
    size_bytes: int = Field(alias="sizeBytes", ge=1)
    clips: list[ClipResult] = Field(max_length=10)


class HighlightResultV1(_Strict):
    """The clip step's result, as the service reads it."""

    schema_version: Literal[1] = Field(alias="schemaVersion")
    # "cloudrun": the Doha CPU job (ADR 0073 decision 13); "cloudrun-gpu": the EU GPU job (addendum).
    runner: Literal["fake", "batch", "cloudrun", "cloudrun-gpu"]
    gpu_seconds: int = Field(alias="gpuSeconds", ge=0, le=24 * 3600)
    reels: list[ReelResult] = Field(max_length=40)

    def to_wire(self) -> dict:
        """The result as JSON-ready data with the wire (camelCase) names."""
        return self.model_dump(by_alias=True, mode="json")


def check_result(spec: HighlightJobSpecV1, result: HighlightResultV1) -> None:
    """Raise ``ValueError`` unless the result answers the spec and kept nobody it shouldn't."""
    by_reel = {r.reel_id: r for r in result.reels}
    if len(by_reel) != len(result.reels) or len(result.reels) != len(spec.reels):
        raise ValueError("not the reels that were asked for")
    for s in spec.reels:
        got = by_reel.get(s.reel_id)
        if got is None:
            raise ValueError(f"reel {s.reel_id} missing")
        clips = {c.clip_id: c for c in got.clips}
        if len(clips) != len(got.clips) or len(got.clips) != len(s.clips):
            raise ValueError(f"reel {s.reel_id}: not the clips that were asked for")
        keep = set(s.keep_track_ids)
        for c in s.clips:
            out = clips.get(c.clip_id)
            if out is None:
                raise ValueError(f"reel {s.reel_id}: clip {c.clip_id} missing")
            shown = [t for t in out.unblurred_track_ids if t not in keep]
            if shown:
                raise ValueError(f"reel {s.reel_id}: {shown[0]} was left visible but is not kept")
            if s.featured_track_id in out.blurred_track_ids:
                raise ValueError(f"reel {s.reel_id}: the featured player was blurred")


# --- boxes from the tracking stage ---------------------------------------------------------------


@dataclass(frozen=True)
class PersonBox:
    """One person's box at one sampled moment; ``track_id`` None = matched to no track."""

    track_id: Optional[str]
    box: tuple[float, float, float, float]  # x1, y1, x2, y2 in pixels


@dataclass
class TrackBoxes:
    """Every person box the tracking stage saw, per sampled moment (ms), and the frame size."""

    width: int
    height: int
    sample_ms: int
    moments: dict[int, list[PersonBox]] = field(default_factory=dict)

    @classmethod
    def from_wire(cls, raw: dict) -> "TrackBoxes":
        """Read the tracking stage's box file (``--boxes-out`` JSON)."""
        moments: dict[int, list[PersonBox]] = {}
        for m in raw["moments"]:
            moments[int(m["tMs"])] = [
                PersonBox(b.get("trackId"), tuple(float(v) for v in b["box"]))  # type: ignore[arg-type]
                for b in m["boxes"]
            ]
        return cls(int(raw["width"]), int(raw["height"]), int(raw["sampleMs"]), moments)

    def to_wire(self) -> dict:
        """The JSON ``from_wire`` reads (boxes and track ids only: no pixel, no person)."""
        return {
            "width": self.width,
            "height": self.height,
            "sampleMs": self.sample_ms,
            "moments": [
                {
                    "tMs": t_ms,
                    "boxes": [{"trackId": b.track_id, "box": [float(v) for v in b.box]} for b in boxes],
                }
                for t_ms, boxes in sorted(self.moments.items())
            ],
        }


def boxes_from_tracks(
    numbered: Iterable[tuple[str, object, object, object]],
    untracked: Iterable[tuple[int, tuple[float, float, float, float]]],
    width: int,
    height: int,
    sample_ms: int,
) -> TrackBoxes:
    """Build ``TrackBoxes`` from the analysis' numbered tracks (``main._paths``) and the person
    detections no track took (``(t_ms, box)``). Read-only use of the tracking stage's output."""
    tb = TrackBoxes(width, height, sample_ms)
    for tid, track, _frames, _xy in numbered:
        for obs in getattr(track, "observations"):
            tb.moments.setdefault(int(obs.frame.t_ms), []).append(PersonBox(tid, tuple(obs.detection.box)))
    for t_ms, box in untracked:
        tb.moments.setdefault(int(t_ms), []).append(PersonBox(None, tuple(box)))
    return tb


def boxes_for_run(
    numbered: Iterable[tuple[str, object, object, object]],
    raw_tracks: Iterable[object],
    untracked: Iterable[tuple[int, tuple[float, float, float, float]]],
    width: int,
    height: int,
    sample_ms: int,
) -> TrackBoxes:
    """Every person box one analysis run saw, for its clip step (the Doha CPU job re-runs it).

    The numbered tracks keep their ids (the ids the service stored); every other person box is
    untracked, so it is always blurred: detections no track took, and the observations of tracks
    the run dropped (too short, past ``MAX_TRACKS``)."""
    numbered = list(numbered)
    kept = {
        (int(o.frame.t_ms), tuple(float(v) for v in o.detection.box))
        for _tid, track, _f, _xy in numbered
        for o in getattr(track, "observations")
    }
    rest = list(untracked)
    for t in raw_tracks:
        for o in getattr(t, "observations"):
            key = (int(o.frame.t_ms), tuple(float(v) for v in o.detection.box))
            if key not in kept:
                rest.append(key)
    return boxes_from_tracks(numbered, rest, width, height, sample_ms)


# --- the blur plan -------------------------------------------------------------------------------


@dataclass(frozen=True)
class Region:
    """A blurred rectangle (even pixels) shown from ``t0`` to ``t1`` seconds into the clip."""

    t0: float
    t1: float
    x: int
    y: int
    w: int
    h: int


@dataclass
class BlurPlan:
    """What to blur in one clip: the boxed regions, the whole-picture spans and the track tally."""

    regions: list[Region] = field(default_factory=list)
    whole: list[tuple[float, float]] = field(default_factory=list)
    blurred_track_ids: set[str] = field(default_factory=set)
    unblurred_track_ids: set[str] = field(default_factory=set)
    untracked: int = 0


def _even_box(box: tuple[float, float, float, float], pad: float, width: int, height: int):
    x1, y1, x2, y2 = box
    pw, ph = (x2 - x1) * pad, (y2 - y1) * pad
    x1, y1 = max(0.0, x1 - pw), max(0.0, y1 - ph)
    x2, y2 = min(float(width), x2 + pw), min(float(height), y2 + ph)
    ix1, iy1 = int(x1) // 2 * 2, int(y1) // 2 * 2
    ix2 = min(width // 2 * 2, (int(x2) + 1) // 2 * 2)
    iy2 = min(height // 2 * 2, (int(y2) + 1) // 2 * 2)
    w, h = max(8, ix2 - ix1), max(8, iy2 - iy1)
    ix1, iy1 = min(ix1, width - w), min(iy1, height - h)
    return max(0, ix1), max(0, iy1), w, h


def blur_plan(clip: ClipSpec, keep: set[str], boxes: TrackBoxes, pad_ratio: float) -> BlurPlan:
    """Which rectangles to blur, when, inside one clip (times relative to the clip's start)."""
    plan = BlurPlan()
    step = max(1, boxes.sample_ms)
    # Sampled moments inside the window: each covers half a step either side.
    times = sorted(t for t in boxes.moments if clip.start_ms - step < t < clip.end_ms + step)
    expected = range(clip.start_ms - clip.start_ms % step, clip.end_ms + 1, step)
    have = set(times)
    # Moments without any box data (a gap of more than 1.5 steps): blur the whole picture.
    for t in expected:
        if not any(abs(t - h) <= step * 1.5 for h in have):
            t0 = max(0.0, (t - step / 2 - clip.start_ms) / 1000)
            t1 = min((clip.end_ms - clip.start_ms) / 1000, (t + step / 2 - clip.start_ms) / 1000)
            if t1 > t0:
                plan.whole.append((round(t0, 3), round(t1, 3)))
    buckets: dict[tuple[str, int], list[tuple[int, tuple[float, float, float, float]]]] = {}
    for t in times:
        for i, pb in enumerate(boxes.moments[t]):
            if pb.track_id is not None and pb.track_id in keep:
                plan.unblurred_track_ids.add(pb.track_id)
                continue
            if pb.track_id is None:
                plan.untracked += 1
                key = (f"u{t}-{i}", t // BUCKET_MS)
            else:
                plan.blurred_track_ids.add(pb.track_id)
                key = (pb.track_id, t // BUCKET_MS)
            buckets.setdefault(key, []).append((t, pb.box))
    length_s = (clip.end_ms - clip.start_ms) / 1000
    for (_who, _b), items in sorted(buckets.items(), key=lambda kv: (kv[1][0][0], kv[0][0])):
        ts = [t for t, _ in items]
        x1 = min(b[0] for _, b in items)
        y1 = min(b[1] for _, b in items)
        x2 = max(b[2] for _, b in items)
        y2 = max(b[3] for _, b in items)
        x, y, w, h = _even_box((x1, y1, x2, y2), pad_ratio, boxes.width, boxes.height)
        t0 = max(0.0, (min(ts) - step - clip.start_ms) / 1000)
        t1 = min(length_s, (max(ts) + step - clip.start_ms) / 1000)
        if t1 > t0:
            plan.regions.append(Region(round(t0, 3), round(t1, 3), x, y, w, h))
    return plan


def filter_graph(plan: BlurPlan, width: int, height: int) -> str:
    """The ffmpeg filter graph for one clip: every region blurred over its time window."""
    regions = list(plan.regions)
    n = len(regions) + len(plan.whole)
    if n == 0:
        return "[0:v]null[vout]"
    parts = [f"[0:v]split={n + 1}[base]" + "".join(f"[s{i}]" for i in range(n))]
    for i, r in enumerate(regions):
        # The chroma planes are half size (yuv420) and boxblur needs a radius under half a plane.
        radius = max(1, min(int(min(r.w, r.h) * BLUR_SHARE), min(r.w, r.h) // 4 - 1))
        parts.append(f"[s{i}]crop={r.w}:{r.h}:{r.x}:{r.y},boxblur={radius}:2[b{i}]")
    for j, _ in enumerate(plan.whole):
        i = len(regions) + j
        radius = max(1, min(width, height) // 8)
        parts.append(f"[s{i}]boxblur={radius}:3[b{i}]")
    prev = "base"
    for i in range(n):
        if i < len(regions):
            r = regions[i]
            pos, (t0, t1) = f"{r.x}:{r.y}", (r.t0, r.t1)
        else:
            pos, (t0, t1) = "0:0", plan.whole[i - len(regions)]
        out = "vout" if i == n - 1 else f"v{i}"
        parts.append(f"[{prev}][b{i}]overlay={pos}:enable='between(t,{t0},{t1})'[{out}]")
        prev = out
    return ";".join(parts)


# --- ffmpeg --------------------------------------------------------------------------------------


def pick_encoder(ffmpeg: str = "ffmpeg") -> str:
    """The first allowed encoder this ffmpeg build has (never a GPL one)."""
    out = subprocess.run(
        [ffmpeg, "-hide_banner", "-encoders"], check=True, capture_output=True, text=True
    ).stdout
    names = {line.split()[1] for line in out.splitlines() if len(line.split()) > 1 and line.startswith(" V")}
    for enc in ENCODERS:
        if enc in names:
            return enc
    raise RuntimeError("no allowed video encoder in this ffmpeg build (libopenh264, h264_nvenc or mpeg4)")


def _encoder_args(encoder: str) -> list[str]:
    if encoder in FORBIDDEN_ENCODERS:
        raise RuntimeError(f"encoder {encoder} is GPL and never used")
    if encoder == "mpeg4":
        return ["-c:v", "mpeg4", "-q:v", "4"]
    if encoder == "h264_nvenc":
        return ["-c:v", "h264_nvenc", "-preset", "p4", "-cq", "26"]
    return ["-c:v", encoder, "-b:v", "2M"]


def cut_clip(
    video: Path, clip: ClipSpec, plan: BlurPlan, width: int, height: int, out: Path, encoder: str, ffmpeg: str = "ffmpeg"
) -> None:
    """Cut one blurred clip (no audio) from the raw video into ``out``.

    The graph is passed inline (``-filter_complex``): ``-filter_complex_script`` is gone from
    ffmpeg 8, and a clip's graph (one region per person-second) stays well under the argument limit.
    """
    cmd = [
        ffmpeg, "-hide_banner", "-loglevel", "error", "-y",
        "-ss", f"{clip.start_ms / 1000:.3f}", "-t", f"{(clip.end_ms - clip.start_ms) / 1000:.3f}",
        "-i", str(video),
        "-filter_complex", filter_graph(plan, width, height), "-map", "[vout]", "-an",
        *_encoder_args(encoder), "-pix_fmt", "yuv420p", "-movflags", "+faststart", str(out),
    ]  # fmt: skip
    subprocess.run(cmd, check=True, capture_output=True)


def join_reel(clips: Sequence[Path], out: Path, ffmpeg: str = "ffmpeg") -> None:
    """Join the clips (same encoder settings) into one reel without re-encoding."""
    with tempfile.NamedTemporaryFile("w", suffix=".txt", delete=False, encoding="utf-8") as fh:
        for c in clips:
            fh.write(f"file '{c.resolve().as_posix()}'\n")
        listing = fh.name
    try:
        cmd = [
            ffmpeg, "-hide_banner", "-loglevel", "error", "-y", "-f", "concat", "-safe", "0",
            "-i", listing, "-c", "copy", "-movflags", "+faststart", str(out),
        ]  # fmt: skip
        subprocess.run(cmd, check=True, capture_output=True)
    finally:
        os.unlink(listing)


def probe_duration_ms(path: Path, ffprobe: str = "ffprobe") -> int:
    """A video's duration in milliseconds, as ffprobe reports it."""
    out = subprocess.run(
        [ffprobe, "-v", "error", "-show_entries", "format=duration", "-of", "default=nw=1:nk=1", str(path)],
        check=True,
        capture_output=True,
        text=True,
    ).stdout.strip()
    return int(round(float(out) * 1000))


@dataclass
class HighlightRun:
    """A finished clip step: the result JSON and the files it wrote, by id."""

    result: dict
    files: dict[str, Path]


def run_highlights(
    raw_spec: dict,
    video: Path,
    boxes: TrackBoxes,
    out_dir: Path,
    runner: Literal["fake", "batch", "cloudrun", "cloudrun-gpu"] = "batch",
    ffmpeg: str = "ffmpeg",
    ffprobe: str = "ffprobe",
    gpu_seconds: Optional[int] = None,
) -> HighlightRun:
    """Cut, blur and join every reel of the spec; the result is checked before it is returned."""
    spec = HighlightJobSpecV1.model_validate(raw_spec)
    if shutil.which(ffmpeg) is None:
        raise RuntimeError("ffmpeg is not installed")
    encoder = pick_encoder(ffmpeg)
    out_dir.mkdir(parents=True, exist_ok=True)
    files: dict[str, Path] = {}
    reels = []
    for r in spec.reels:
        keep = set(r.keep_track_ids)
        clip_paths: list[Path] = []
        clips = []
        for c in r.clips:
            plan = blur_plan(c, keep, boxes, spec.blur.pad_ratio)
            path = out_dir / f"{c.clip_id}.mp4"
            cut_clip(video, c, plan, boxes.width, boxes.height, path, encoder, ffmpeg)
            clip_paths.append(path)
            files[c.clip_id] = path
            clips.append(
                {
                    "clipId": c.clip_id,
                    "durationMs": probe_duration_ms(path, ffprobe),
                    "sizeBytes": path.stat().st_size,
                    "blurredTrackIds": sorted(plan.blurred_track_ids),
                    "unblurredTrackIds": sorted(plan.unblurred_track_ids),
                    "untrackedBlurred": plan.untracked,
                    "wholePictureBlurs": len(plan.whole),
                }
            )
        reel_path = out_dir / f"{r.reel_id}.mp4"
        join_reel(clip_paths, reel_path, ffmpeg)
        files[r.reel_id] = reel_path
        reels.append(
            {
                "reelId": r.reel_id,
                "durationMs": probe_duration_ms(reel_path, ffprobe),
                "sizeBytes": reel_path.stat().st_size,
                "clips": clips,
            }
        )
    seconds = sum(x["durationMs"] for x in reels) / 1000
    result = HighlightResultV1.model_validate(
        {
            "schemaVersion": SCHEMA_VERSION,
            "runner": runner,
            "gpuSeconds": gpu_seconds if gpu_seconds is not None else max(1, int(round(seconds * 2))),
            "reels": reels,
        }
    )
    check_result(spec, result)
    return HighlightRun(result.to_wire(), files)


__all__ = [
    "BlurPlan",
    "ENCODERS",
    "FORBIDDEN_ENCODERS",
    "HighlightJobSpecV1",
    "HighlightResultV1",
    "PersonBox",
    "TrackBoxes",
    "blur_plan",
    "boxes_for_run",
    "boxes_from_tracks",
    "check_result",
    "filter_graph",
    "run_highlights",
]
