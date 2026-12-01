"""The Doha face-blur pass (ADR 0073 phase B, owner ruling 28 Nov 2026): the original in, a copy with
every person's head area blurred out, no audio.

The GPU job outside Doha may read only this copy. It runs on the Doha CPU job (job kind ``blur``),
before any GPU job of the same video can start; the service refuses a GPU start without a succeeded
blur of the current version (services/academorix/coaching/video-analysis blur-rules.ts).

How (``face-blur-1``):

- The detector (the shipped RF-DETR weights, person class) looks every ``sampleMs`` of video with a
  low score floor (``minScore``): over-blurring a shadow is fine, missing a child is not.
- Each person box's head area (the top ``headShare`` of the box, padded by ``padRatio``) is kept
  blurred for ``holdMs`` after the look that found it, so a moving head stays covered between looks.
- Blurring is a mosaic: the area is cut into blocks of at least ``blockPx`` pixels, never more than
  four blocks across its longer side, and each block is filled with its mean colour. Irreversible.
- Audio is dropped. Frames live only in memory, between ffmpeg's decoder and encoder pipes.

Versioning: ``BLUR_VERSIONS`` mirrors the service's table. A job spec naming an unknown version, or
parameters whose SHA-256 (canonical JSON, sorted keys) differs from this table's, is refused before
the video is read, so the service and the worker never disagree silently about how a copy was made.
Nothing here returns a box, a position or a frame: the result is counts and hashes only.
"""

from __future__ import annotations

import hashlib
import json
import math
from dataclasses import dataclass
from typing import Any, Callable, Iterable, Optional, Sequence

from .detectors.base import Detection, Frame

#: Every blur version this worker knows (services/academorix/coaching/video-analysis/src/modules/blur/functions/blur-rules.function.ts).
BLUR_VERSIONS: dict[str, dict[str, Any]] = {
    "face-blur-1": {
        "mode": "head",
        "headShare": 0.32,
        "padRatio": 0.25,
        "minScore": 0.2,
        "sampleMs": 200,
        "holdMs": 400,
        "blockPx": 12,
        "audio": "drop",
    },
}
#: The detector classes that are people (their head areas are blurred); the ball is not.
PEOPLE = ("player", "goalkeeper", "referee")
#: A head area is never more than this many mosaic blocks across its longer side.
MAX_BLOCKS_ACROSS = 4


class BlurRefused(Exception):
    """The job's blur spec is not one this worker knows (version or parameters)."""


def canonical_json(value: Any) -> str:
    """JSON with sorted keys and no spaces: the text the service hashes too."""
    return json.dumps(value, sort_keys=True, separators=(",", ":"))


def params_sha256(params: dict[str, Any]) -> str:
    """The SHA-256 of the blur parameters' canonical JSON (hex)."""
    return hashlib.sha256(canonical_json(params).encode()).hexdigest()


@dataclass(frozen=True)
class BlurParams:
    """One checked version of the blur parameters and its digest."""

    version: str
    head_share: float
    pad_ratio: float
    min_score: float
    sample_ms: int
    hold_ms: int
    block_px: int
    sha256: str


def check_spec(spec: Any) -> BlurParams:
    """The job's ``{"blur": {version, params, paramsSha256}}``, checked against this worker's table."""
    blur = spec.get("blur") if isinstance(spec, dict) else None
    if not isinstance(blur, dict):
        raise BlurRefused("no blur spec")
    version = blur.get("version")
    known = BLUR_VERSIONS.get(version) if isinstance(version, str) else None
    if known is None:
        raise BlurRefused("unknown blur version")
    params = blur.get("params")
    if not isinstance(params, dict) or canonical_json(params) != canonical_json(known):
        raise BlurRefused("blur parameters differ from this worker's version")
    sha = params_sha256(known)
    if blur.get("paramsSha256") != sha:
        raise BlurRefused("blur parameter hash differs")
    return BlurParams(
        version=version,
        head_share=float(known["headShare"]),
        pad_ratio=float(known["padRatio"]),
        min_score=float(known["minScore"]),
        sample_ms=int(known["sampleMs"]),
        hold_ms=int(known["holdMs"]),
        block_px=int(known["blockPx"]),
        sha256=sha,
    )


def head_region(
    box: tuple[float, float, float, float], p: BlurParams, width: int, height: int
) -> Optional[tuple[int, int, int, int]]:
    """The padded head area of a person box as ``(x, y, w, h)`` in whole pixels inside the frame."""
    x1, y1, x2, y2 = box
    bw, bh = max(0.0, x2 - x1), max(0.0, y2 - y1)
    if bw <= 0 or bh <= 0:
        return None
    hh = bh * p.head_share
    px, py = bw * p.pad_ratio, hh * p.pad_ratio
    left, top = max(0.0, x1 - px), max(0.0, y1 - py)
    right, bottom = min(float(width), x2 + px), min(float(height), y1 + hh + py)
    ix, iy = int(math.floor(left)), int(math.floor(top))
    iw, ih = int(math.ceil(right)) - ix, int(math.ceil(bottom)) - iy
    if iw <= 0 or ih <= 0:
        return None
    return ix, iy, iw, ih


def mosaic(pixels: Any, region: tuple[int, int, int, int], block_px: int) -> None:
    """Fill ``region`` of an HxWx3 uint8 array, in place, with blocks of their mean colour."""
    x, y, w, h = region
    block = max(block_px, math.ceil(max(w, h) / MAX_BLOCKS_ACROSS), 1)
    for by in range(y, y + h, block):
        for bx in range(x, x + w, block):
            cell = pixels[by : min(by + block, y + h), bx : min(bx + block, x + w)]
            if cell.size:
                cell[...] = cell.reshape(-1, cell.shape[-1]).mean(axis=0).astype(pixels.dtype)


@dataclass
class BlurReport:
    """Counts only: frames written, head areas blurred (one per person per look), length."""

    frames: int = 0
    regions_blurred: int = 0
    duration_ms: int = 0


def run_face_blur(
    frames: Iterable[Frame],
    detect: Callable[[Frame], Sequence[Detection]],
    write: Callable[[Any], None],
    p: BlurParams,
) -> BlurReport:
    """Blur every frame and hand it to ``write`` (the encoder). A detector failure stops the pass:
    a frame is never written unblurred because the detector could not look."""
    rep = BlurReport()
    active: list[tuple[tuple[int, int, int, int], int]] = []
    next_look = 0
    last_ms = 0
    for frame in frames:
        if frame.pixels is None:
            raise ValueError("the blur pass needs decoded frames")
        t = frame.t_ms
        last_ms = t
        if t >= next_look:
            fresh = []
            for d in detect(frame):
                if d.cls in PEOPLE and d.score >= p.min_score:
                    r = head_region(d.box, p, frame.width, frame.height)
                    if r:
                        fresh.append((r, t + p.hold_ms))
            rep.regions_blurred += len(fresh)
            active = [a for a in active if a[1] >= t] + fresh
            next_look = t + p.sample_ms
        else:
            active = [a for a in active if a[1] >= t]
        pixels = frame.pixels.copy()
        for region, _until in active:
            mosaic(pixels, region, p.block_px)
        write(pixels)
        rep.frames += 1
    rep.duration_ms = last_ms if rep.frames else 0
    return rep


def blur_result(p: BlurParams, rep: BlurReport, out_path: str) -> dict[str, Any]:
    """The pass's result for the service: the version, the parameters' hash, counts and the copy's
    size and SHA-256. Nothing about a person, a box or a frame."""
    h = hashlib.sha256()
    size = 0
    with open(out_path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1024 * 1024), b""):
            h.update(chunk)
            size += len(chunk)
    return {
        "schemaVersion": 1,
        "blur": {
            "version": p.version,
            "paramsSha256": p.sha256,
            "sizeBytes": size,
            "sha256": h.hexdigest(),
            "durationMs": int(rep.duration_ms),
            "regionsBlurred": int(rep.regions_blurred),
        },
    }
