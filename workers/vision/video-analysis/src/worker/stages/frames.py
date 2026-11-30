"""Frames stage: sample frames for analysis (5-10 fps, ADR 0041).

The real source decodes the raw video with ffmpeg (a GPL build, run as a separate program) into a
temporary directory that is deleted when the job ends; frames are never stored, uploaded or kept.
Until the video DPIA is signed only the fake source exists: it yields frame indexes and times with
no pixels at all.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Iterator

from ..detectors.base import Frame


class NotConfigured(RuntimeError):
    """A real provider was asked for before the video DPIA / detector licence sign-off."""


@dataclass(frozen=True)
class FrameSpec:
    """Which frames to sample: duration, analysis rate and frame size."""

    duration_s: int
    analysis_fps: float
    width: int
    height: int


def fake_frames(spec: FrameSpec) -> Iterator[Frame]:
    """Frame times at the analysis rate over the whole video; no pixels."""
    total = int(spec.duration_s * spec.analysis_fps)
    step_ms = 1000.0 / spec.analysis_fps
    for i in range(total):
        yield Frame(index=i, t_ms=int(round(i * step_ms)), width=spec.width, height=spec.height)


def video_frames(spec: FrameSpec, source: str) -> Iterator[Frame]:
    """The frame source named by the job spec; only ``fake`` is configured."""
    if source != "fake":
        raise NotConfigured("real video decoding is not configured until the video DPIA is signed")
    return fake_frames(spec)


@dataclass(frozen=True)
class VideoInfo:
    """What ffprobe reports about a video: frame size and duration."""

    width: int
    height: int
    duration_s: float


def probe_video(path: str, ffprobe: str = "ffprobe") -> VideoInfo:
    """Width, height and duration of a local video (ffprobe as a subprocess, never a shell)."""
    import json
    import subprocess

    out = subprocess.run(
        [
            ffprobe,
            "-v",
            "error",
            "-select_streams",
            "v:0",
            "-show_entries",
            "stream=width,height,duration:format=duration",
            "-of",
            "json",
            path,
        ],
        check=True,
        capture_output=True,
        text=True,
        timeout=60,
    )
    data = json.loads(out.stdout)
    stream = (data.get("streams") or [{}])[0]
    duration = stream.get("duration") or (data.get("format") or {}).get("duration")
    if not stream.get("width") or not duration:
        raise ValueError("not a readable video")
    return VideoInfo(int(stream["width"]), int(stream["height"]), float(duration))


def ffmpeg_frames(
    path: str,
    fps: float,
    info: VideoInfo,
    max_width: int = 1920,
    ffmpeg: str = "ffmpeg",
) -> Iterator[Frame]:
    """Decode at ``fps`` into RGB arrays streamed over a pipe: nothing is written to disk.

    ffmpeg runs as a subprocess (a GPL build in the worker image); each frame lives only while
    the stages look at it. Frames wider than ``max_width`` are scaled down (aspect kept).
    """
    import subprocess

    import numpy as np

    w, h = info.width, info.height
    if w > max_width:
        h = int(round(h * max_width / w / 2)) * 2
        w = max_width
    cmd = [
        ffmpeg,
        "-v",
        "error",
        "-nostdin",
        "-i",
        path,
        "-an",
        "-vf",
        f"fps={fps},scale={w}:{h}",
        "-f",
        "rawvideo",
        "-pix_fmt",
        "rgb24",
        "-",
    ]
    size = w * h * 3
    step_ms = 1000.0 / fps
    proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    try:
        assert proc.stdout is not None
        i = 0
        while True:
            buf = proc.stdout.read(size)
            if len(buf) < size:
                break
            pixels = np.frombuffer(buf, dtype=np.uint8).reshape(h, w, 3)
            yield Frame(index=i, t_ms=int(round(i * step_ms)), width=w, height=h, pixels=pixels)
            i += 1
    finally:
        if proc.stdout:
            proc.stdout.close()
        proc.kill()
        proc.wait()
