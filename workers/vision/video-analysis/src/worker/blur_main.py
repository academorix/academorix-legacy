"""The Doha face-blur pass CLI (job kind ``blur``; ``worker/face_blur.py``): the original in, the
blurred copy and its result out.

    python -I -m worker.blur_main --spec spec.json --video input.video --out-video blurred.mp4 --out result.json

The weights are the job's shipped detector weights (``ACADEMORIX_RFDETR_WEIGHTS``, checked by the
detector against the register). ffmpeg decodes and encodes as subprocesses over pipes (the image's
ffmpeg is a GPL build, never linked; the encoders are clips.py's, never libx264 / libx265): frames
are never written anywhere but the encoder's pipe. Exit 3 when the blur spec is refused.
"""

from __future__ import annotations

import argparse
import json
import subprocess
import sys
from fractions import Fraction
from pathlib import Path
from typing import Iterator, Optional

from .clips import _encoder_args, pick_encoder
from .detectors.base import Frame
from .face_blur import BlurRefused, blur_result, check_spec, run_face_blur

SPEC_REFUSED = 3


def probe(path: str, ffprobe: str = "ffprobe") -> tuple[int, int, Fraction]:
    """Width, height and frame rate of the video's first stream."""
    out = subprocess.run(
        [ffprobe, "-v", "error", "-select_streams", "v:0", "-show_entries",
         "stream=width,height,avg_frame_rate", "-of", "json", path],
        check=True, capture_output=True, text=True, timeout=60,
    ).stdout  # fmt: skip
    s = (json.loads(out).get("streams") or [{}])[0]
    rate = Fraction(str(s.get("avg_frame_rate") or "0/1"))
    if not s.get("width") or rate <= 0:
        raise ValueError("not a readable video")
    return int(s["width"]), int(s["height"]), rate


def decode(path: str, width: int, height: int, rate: Fraction, ffmpeg: str = "ffmpeg") -> Iterator[Frame]:
    """Every frame as RGB, over a pipe (no audio, never to disk)."""
    import numpy as np

    cmd = [ffmpeg, "-v", "error", "-nostdin", "-i", path, "-an", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"]
    size = width * height * 3
    proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
    out = proc.stdout
    try:
        i = 0
        while out is not None:
            buf = out.read(size)
            if len(buf) < size:
                break
            pixels = np.frombuffer(buf, dtype=np.uint8).reshape(height, width, 3)
            yield Frame(index=i, t_ms=int(round(i * 1000 / rate)), width=width, height=height, pixels=pixels)
            i += 1
    finally:
        if out is not None:
            out.close()
        proc.kill()
        proc.wait()


def encoder(out: str, width: int, height: int, rate: Fraction, ffmpeg: str = "ffmpeg") -> subprocess.Popen:
    """The encoder reading RGB frames on stdin: no audio, an allowed (non-GPL) encoder only."""
    cmd = [
        ffmpeg, "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{width}x{height}",
        "-r", f"{rate.numerator}/{rate.denominator}", "-i", "-", "-an",
        *_encoder_args(pick_encoder(ffmpeg)), "-pix_fmt", "yuv420p", "-movflags", "+faststart", out,
    ]  # fmt: skip
    return subprocess.Popen(cmd, stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def cli(argv: Optional[list[str]] = None) -> int:
    """Run the Doha face-blur pass on one video from a checked spec; returns the exit code."""
    ap = argparse.ArgumentParser(description="Academorix Doha face-blur pass")
    ap.add_argument("--spec", required=True, help="the job spec JSON ({blur: {version, params, paramsSha256}})")
    ap.add_argument("--video", required=True, help="the original (a local path inside the job)")
    ap.add_argument("--out-video", required=True, help="where the blurred copy goes")
    ap.add_argument("--out", required=True, help="where the result JSON goes")
    args = ap.parse_args(argv)
    try:
        p = check_spec(json.loads(Path(args.spec).read_text(encoding="utf-8")))
    except BlurRefused as e:
        print(f"refused: {e}", file=sys.stderr)
        return SPEC_REFUSED
    from .detectors.rfdetr import RfDetrDetector

    width, height, rate = probe(args.video)
    detector = RfDetrDetector(thresholds={"player": p.min_score})
    enc = encoder(args.out_video, width, height, rate)
    try:
        stdin = enc.stdin
        if stdin is None:
            raise RuntimeError("the encoder has no input pipe")
        rep = run_face_blur(
            decode(args.video, width, height, rate),
            detector.detect,
            lambda pixels: stdin.write(pixels.tobytes()),
            p,
        )
        stdin.close()
        if enc.wait() != 0:
            print("encoder failed", file=sys.stderr)
            return 4
    finally:
        detector.close()
        if enc.poll() is None:
            enc.kill()
            enc.wait()
    Path(args.out).write_text(json.dumps(blur_result(p, rep, args.out_video)), encoding="utf-8")
    return 0


if __name__ == "__main__":
    raise SystemExit(cli())
