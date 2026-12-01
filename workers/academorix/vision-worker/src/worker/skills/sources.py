"""Where a clip's keypoints come from.

- ``FixtureSource`` reads a recorded ``KeypointClip`` (JSON). Tests and the local fake use it: no
  video, no model, no frame.
- ``RtmposeSource`` is the production seam: ffmpeg (subprocess, a GPL build) decodes the clip into
  a temporary directory at 15 fps, RTMPose (Apache-2.0, through rtmlib on onnxruntime, both
  Apache-2.0 / MIT) finds the one player's COCO-17 keypoints, and the ball comes from the
  Apache-2.0 detector behind ``worker.detectors`` (RF-DETR, ADR 0042). Weights live under
  ``~/.cache/academorix/video-models`` and are never committed. It refuses until the owner signs
  the video DPIA (``apps/academorix/help/src/internal/policies/dpia-video-analysis.md`` section 16): until then nothing reads a
  real clip. Never Ultralytics / YOLO (AGPL-3.0).

No source returns a face, a crop or an image: only keypoints, the ball and a count of other people
in view. Frames are deleted with the temporary directory when the job ends. A phone clip may carry
sound: the decode drops it (``-an``, see ``skills_decode_command``), so no audio is ever decoded,
written or measured.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Protocol

from ..stages.frames import NotConfigured
from .schema import KeypointClip

MODEL_DIR = Path.home() / ".cache" / "academorix" / "video-models"
RTMPOSE_NOT_CONFIGURED = "RTMPose is not configured until the video DPIA is signed"


SKILLS_DECODE_FPS = 15


def skills_decode_command(
    clip_path: str, out_dir: str, fps: int = SKILLS_DECODE_FPS, ffmpeg: str = "ffmpeg"
) -> list[str]:
    """The ffmpeg argument list that turns a skills clip into still frames for the pose model.

    ``-an`` drops the audio stream (and ``-sn`` / ``-dn`` subtitles and data): nothing of the
    clip's sound is decoded or written. The output is numbered PNG frames only, in ``out_dir``
    (a private temporary directory removed when the job ends). Never a shell: the list is passed
    to ``subprocess`` as is.
    """
    return [
        ffmpeg,
        "-v",
        "error",
        "-nostdin",
        "-i",
        clip_path,
        "-an",
        "-sn",
        "-dn",
        "-vf",
        f"fps={fps}",
        "-f",
        "image2",
        str(Path(out_dir) / "f%05d.png"),
    ]


class PoseBallSource(Protocol):
    """Where a clip's keypoints and ball come from."""

    name: str

    def clip(self, object_key: str) -> KeypointClip:
        """The keypoint clip for an object key."""
        ...


class FixtureSource:
    """A recorded keypoint clip from disk (``object_key`` is the fixture path)."""

    name = "fixture"

    def clip(self, object_key: str) -> KeypointClip:
        """Read a recorded keypoint clip from its file."""
        return KeypointClip.model_validate(json.loads(Path(object_key).read_text(encoding="utf-8")))


class RtmposeSource:
    """The real pose + ball source (the seam). Refuses before the DPIA sign-off."""

    name = "rtmpose"

    def clip(self, object_key: str) -> KeypointClip:  # pragma: no cover - refuses
        """Refused: RTMPose is not configured before the DPIA."""
        raise NotConfigured(RTMPOSE_NOT_CONFIGURED)


def source_for(name: str) -> PoseBallSource:
    """The keypoint source by name; anything but ``fixture`` is refused before the DPIA."""
    if name == "fixture":
        return FixtureSource()
    if name == "rtmpose":
        return RtmposeSource()
    raise NotConfigured(f"unknown pose source {name!r}: only 'fixture' runs before the DPIA")
