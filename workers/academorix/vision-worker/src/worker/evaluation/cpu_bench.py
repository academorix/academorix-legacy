"""CPU benchmark of the real pipeline per detector backend (ADR 0073), on the licensed adult clip ONLY.

    python -I -m worker.evaluation.cpu_bench \\
        --video ~/.cache/academorix/video-samples/sample-adult-football-17s.webm \\
        --licence <the licence file kept next to it> \\
        --weights ~/.cache/academorix/video-models/rfdetr-small-coco/rf-detr-small.pth \\
        --licensed-adult-clip --threads 8 --out cpu-bench.json

What it measures, per backend (``torch``, ``onnx``, ``onnx-int8``, ``openvino``): the whole run of
``worker.main.run_job`` on the clip at 5 frames a second, on the CPU, with the stage times the run
report already keeps (prepare = weights check + model load + export, decode, detect, track, OCR),
frames a second per stage, and the estimated minutes for a 60-minute match (prepare once, the rest
scaled by the clip's length). The report is numbers only: no frame, crop, path of a person or name.

Rules (CTO ruling 27 Nov 2026, ADR 0073):

- **Only the licensed adult clip recorded in ADR 0042** (CC BY-SA 4.0, an adult international match;
  kept on the owner's Mac, never committed). Never academy footage, never a child: the command
  refuses to start without ``--licensed-adult-clip`` and an existing ``--licence`` file, and it
  never downloads a video.
- CPU only, local only: torch, ONNX Runtime and OpenVINO are told the thread count (``--threads``,
  8 = a Cloud Run job's vCPUs). Nothing is uploaded.
- The numbers are a developer machine's, not Cloud Run's: the report records the CPU model, the
  thread count and the platform so the runbook can say what was measured where.
"""

from __future__ import annotations

import argparse
import json
import os
import platform
import sys
import time
from pathlib import Path
from typing import Mapping, Optional, Sequence

from ..detectors.backends import BACKEND_ENV, BACKENDS, DEVICE_ENV, THREADS_ENV

MATCH_SECONDS = 3600
ANALYSIS_FPS = 5


def minutes_per_match(rep: Mapping, match_s: int = MATCH_SECONDS) -> Optional[float]:
    """Estimated minutes for a ``match_s`` video from one run report (``RunReport.as_dict``).

    The detector is prepared once per job; everything after it grows with the video's length."""
    duration = float((rep.get("video") or {}).get("durationS") or 0)
    wall = float(rep.get("wallS") or 0)
    prepare = float((rep.get("stageSeconds") or {}).get("prepare") or 0)
    if duration <= 0 or wall <= 0:
        return None
    per_video_second = max(0.0, wall - prepare) / duration
    return round((prepare + per_video_second * match_s) / 60.0, 1)


def stage_fps(rep: Mapping) -> dict[str, Optional[float]]:
    """Frames a second per stage (None when a stage took no time)."""
    frames = int(rep.get("frames") or 0)
    out: dict[str, Optional[float]] = {}
    for k, v in (rep.get("stageSeconds") or {}).items():
        if k == "prepare":
            continue
        out[k] = round(frames / float(v), 2) if frames and v else None
    out["whole"] = round(frames / float(rep["wallS"]), 2) if frames and rep.get("wallS") else None
    return out


def summary(backend: str, rep: Mapping) -> dict:
    """One backend's line in the benchmark report."""
    return {
        "backend": backend,
        "device": rep.get("device"),
        "frames": rep.get("frames"),
        "stageSeconds": rep.get("stageSeconds"),
        "framesPerSecond": stage_fps(rep),
        "secondsPerVideoSecond": rep.get("secondsPerVideoSecond"),
        "estMinutesPer60MinMatch": minutes_per_match(rep),
        "detections": rep.get("detections"),
    }


def cpu_model() -> str:
    """The CPU's model name (``/proc/cpuinfo``), else what ``platform`` reports."""
    try:
        with open("/proc/cpuinfo", encoding="utf-8") as fh:
            for line in fh:
                if line.startswith("model name"):
                    return line.split(":", 1)[1].strip()
    except OSError:
        pass
    return platform.processor() or platform.machine()


def check_inputs(args: argparse.Namespace) -> None:
    """Refuse anything but the licensed adult clip and a known set of backends."""
    if not args.licensed_adult_clip:
        raise SystemExit("refused: pass --licensed-adult-clip (the ADR 0042 clip only, never academy footage)")
    if not args.licence or not Path(args.licence).is_file():
        raise SystemExit("refused: --licence must name the clip's licence file")
    if not Path(args.video).is_file():
        raise SystemExit("refused: --video is not a file (nothing is downloaded)")
    if not Path(args.weights).is_file():
        raise SystemExit("refused: --weights is not a file")
    unknown = [b for b in args.backends if b not in BACKENDS]
    if unknown:
        raise SystemExit(f"refused: unknown backend(s) {', '.join(unknown)}")
    if not 1 <= args.threads <= 64:
        raise SystemExit("refused: --threads must be 1 to 64")


def parse(argv: Optional[Sequence[str]] = None) -> argparse.Namespace:
    """The benchmark's command line."""
    ap = argparse.ArgumentParser(description="CPU benchmark per detector backend (licensed adult clip only)")
    ap.add_argument("--video", required=True)
    ap.add_argument("--licence", required=True)
    ap.add_argument("--weights", required=True)
    ap.add_argument("--licensed-adult-clip", action="store_true")
    ap.add_argument("--backends", default=",".join(BACKENDS), type=lambda v: [b.strip() for b in v.split(",") if b.strip()])
    ap.add_argument("--threads", type=int, default=8)
    ap.add_argument("--out", default="cpu-bench.json")
    return ap.parse_args(argv)


def main(argv: Optional[Sequence[str]] = None) -> int:
    """Run the licensed adult clip once per backend on the CPU and write the measurements."""
    args = parse(argv)
    check_inputs(args)
    from ..main import run_job
    from ..real import RunReport

    os.environ[THREADS_ENV] = str(args.threads)
    # PyTorch on the CPU too (not MPS or CUDA): every backend is measured on the same CPU.
    os.environ[DEVICE_ENV] = "cpu"
    runs = []
    for backend in args.backends:
        os.environ[BACKEND_ENV] = backend
        rep = RunReport()
        spec = {
            "jobId": "vjb_bench",
            "objectKey": "local-licensed-adult-clip",
            "analysisFps": ANALYSIS_FPS,
            "pitch": {"lengthM": 105, "widthM": 68},
            "detector": "rf-detr",
            "videoPath": str(args.video),
            "speeds": {"highSpeedMps": 5.5, "sprintMps": 7.0, "sprintMinS": 1.0, "involvementRadiusM": 1.5},
            "heatmap": {"cols": 12, "rows": 8},
        }
        t0 = time.perf_counter()
        run_job(spec, report=rep, weights_path=str(args.weights))
        print(f"cpu-bench: {backend} done in {time.perf_counter() - t0:.1f} s", file=sys.stderr)
        runs.append(summary(backend, rep.as_dict()))
    out = {
        "measured": True,
        "clip": "ADR 0042 licensed adult clip (CC BY-SA 4.0)",
        "analysisFps": ANALYSIS_FPS,
        "threads": args.threads,
        "cpu": cpu_model(),
        "platform": f"{platform.system()} {platform.machine()}",
        "python": platform.python_version(),
        "runs": runs,
    }
    Path(args.out).write_text(json.dumps(out, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(out, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
