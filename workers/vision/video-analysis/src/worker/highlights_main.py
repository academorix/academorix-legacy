"""Highlight clip step CLI (``video.highlights``): spec + video + boxes in, blurred MP4s + result out.

    python -m worker.highlights_main --job spec.json --video match.mp4 --boxes boxes.json --out-dir out/

Writes one MP4 per clip and per reel into ``--out-dir`` and the ``HighlightResultV1`` JSON to
``--out`` (default: stdout). The backend's batch clip runner refuses until the video DPIA is
signed; locally this runs on synthetic test video only.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Optional

from .clips import TrackBoxes, run_highlights


def cli(argv: Optional[list[str]] = None) -> int:
    """Run the highlight clip step: cut, blur and write the reels a job spec asks for."""
    ap = argparse.ArgumentParser(description="Academorix highlight clip step")
    ap.add_argument("--job", required=True, help="the HighlightJobSpecV1 JSON")
    ap.add_argument("--video", required=True, help="the raw match video (a local path inside the job)")
    ap.add_argument("--boxes", required=True, help="the tracking stage's person boxes (TrackBoxes JSON)")
    ap.add_argument("--out-dir", required=True, help="where the blurred clips and reels go")
    ap.add_argument("--out", help="where to write the result JSON (default: stdout)")
    args = ap.parse_args(argv)
    spec = json.loads(Path(args.job).read_text(encoding="utf-8"))
    boxes = TrackBoxes.from_wire(json.loads(Path(args.boxes).read_text(encoding="utf-8")))
    try:
        run = run_highlights(spec, Path(args.video), boxes, Path(args.out_dir))
    except ValueError as e:
        print(f"refused: {e}", file=sys.stderr)
        return 4
    text = json.dumps(run.result, indent=2) + "\n"
    if args.out:
        Path(args.out).write_text(text, encoding="utf-8")
    else:
        sys.stdout.write(text)
    return 0


if __name__ == "__main__":
    raise SystemExit(cli())
