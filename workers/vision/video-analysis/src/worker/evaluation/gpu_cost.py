"""Measure GPU seconds per video hour on the analysis machine (ACA-874, backlog row V27).

    # One measured run per consented video (the real pipeline, the worker's own settings):
    ~/.cache/academorix/video-venv/bin/python -m worker.evaluation.gpu_cost run \\
        --job <eval>/oryx-match-1.job.json --video <eval>/oryx-match-1.mp4 \\
        --label oryx-match-1 --weights <weights.pt> --out <eval>/gpu-cost.jsonl

    # The summary for the results template (plain Python, no ML needed):
    python -m worker.evaluation.gpu_cost summary --records <eval>/gpu-cost.jsonl \\
        --markdown <eval>/gpu-cost.md

``run`` times the whole job the way the AWS Batch entrypoint does (``worker/batch.py``: wall
clock from start to result, rounded up, model load included), plus the pipeline's own run report
(stage seconds, frames, resolution). One JSON line per run is appended to ``--out``.

``summary`` pools the runs: total video hours, pooled GPU seconds per video hour (sum of GPU
seconds over sum of video hours), median and worst run, grouped by device, set against the
planning figure (1.5 GPU seconds per video second = 5,400 per video hour,
``cbc6fc6270:docs/plans/video-phase-research-2026-11-12.md`` section 7). A run on a CPU is kept but never
counted as a GPU measurement.

What a record holds: a short label the operator chose (``oryx-match-1``), the device kind and GPU
model, durations, frame counts and stage seconds. Never the video's path or file name, a frame, a
box, a track, a shirt number or anything about a person. The result JSON of the run is not kept.
"""

from __future__ import annotations

import argparse
import json
import math
import re
import statistics
import sys
import time
from typing import Iterable, Optional, Sequence

RECORD_VERSION = "1"
# cbc6fc6270:docs/plans/video-phase-research-2026-11-12.md section 7: 1.5 GPU-minutes per match minute.
PLANNING_GPU_SECONDS_PER_VIDEO_HOUR = 1.5 * 3600
# The same cap the Batch entrypoint uses for one job.
MAX_GPU_SECONDS = 86_400
LABEL_RE = re.compile(r"^[a-z0-9][a-z0-9-]{0,39}$")
GPU_DEVICES = ("cuda", "mps")


class GpuCostError(ValueError):
    """A record or an argument that this harness refuses."""


def check_label(label: str) -> str:
    """A short operator label: lowercase letters, digits and dashes. Never a path or a name."""
    if not LABEL_RE.match(label or ""):
        raise GpuCostError(
            "label must be 1-40 lowercase letters, digits or dashes (e.g. oryx-match-1); "
            "never a file name, a path or a person's name"
        )
    return label


def device_kind(device: str) -> str:
    """The device family of a torch device name: ``cuda``, ``mps``, ``cpu`` or ``unknown``."""
    d = (device or "").lower()
    for kind in ("cuda", "mps", "cpu"):
        if d.startswith(kind):
            return kind
    return "unknown"


def make_record(
    label: str,
    report: dict,
    wall_s: float,
    *,
    gpu_model: Optional[str] = None,
    weights: Optional[str] = None,
    measured_at: Optional[str] = None,
) -> dict:
    """One measurement from the pipeline's run report and the timed wall clock of the whole job.

    ``report`` is ``RunReport.as_dict()``; ``weights`` is a short tag (``v1`` / ``v2``), never a path.
    """
    check_label(label)
    if weights is not None and not LABEL_RE.match(weights):
        raise GpuCostError("weights must be a short tag such as v1 or v2, never a path")
    video = report.get("video") or {}
    duration_s = float(video.get("durationS") or 0.0)
    if duration_s <= 0:
        raise GpuCostError("the run report has no video duration")
    if wall_s <= 0:
        raise GpuCostError("the measured wall clock must be positive")
    gpu_seconds = min(MAX_GPU_SECONDS, max(1, math.ceil(wall_s)))
    device = str(report.get("device") or "")
    kind = device_kind(device)
    stages = report.get("stageSeconds") or {}
    return {
        "version": RECORD_VERSION,
        "label": label,
        "weights": weights,
        "measuredAt": measured_at or time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "device": kind,
        "gpuModel": (gpu_model or None) if kind in GPU_DEVICES else None,
        "isGpuMeasurement": kind in GPU_DEVICES,
        "videoSeconds": round(duration_s, 2),
        "width": int(video.get("width") or 0),
        "height": int(video.get("height") or 0),
        "analysisFps": float(report.get("analysisFps") or 0.0),
        "frames": int(report.get("frames") or 0),
        "wallS": round(wall_s, 2),
        "pipelineS": round(float(report.get("wallS") or 0.0), 2),
        "gpuSeconds": gpu_seconds,
        "gpuSecondsPerVideoHour": round(gpu_seconds / duration_s * 3600, 1),
        "stageSeconds": {k: round(float(stages.get(k) or 0.0), 2) for k in ("detect", "track", "ocr")},
        "calibrated": bool(report.get("calibrated")),
    }


_RECORD_KEYS = {
    "version", "label", "weights", "measuredAt", "device", "gpuModel", "isGpuMeasurement",
    "videoSeconds", "width", "height", "analysisFps", "frames", "wallS", "pipelineS", "gpuSeconds",
    "gpuSecondsPerVideoHour", "stageSeconds", "calibrated",
}  # fmt: skip


def parse_record(raw: dict) -> dict:
    """Check a stored record: known keys only, so nothing else creeps into the file."""
    if not isinstance(raw, dict) or raw.get("version") != RECORD_VERSION:
        raise GpuCostError("not a gpu-cost record (version 1)")
    extra = set(raw) - _RECORD_KEYS
    if extra:
        raise GpuCostError(f"unexpected fields in a gpu-cost record: {sorted(extra)}")
    check_label(raw.get("label", ""))
    if float(raw.get("videoSeconds") or 0) <= 0 or int(raw.get("gpuSeconds") or 0) <= 0:
        raise GpuCostError("a gpu-cost record needs positive videoSeconds and gpuSeconds")
    return raw


def read_records(lines: Iterable[str]) -> list[dict]:
    """Parse a JSON-lines file of run records (blank lines skipped)."""
    out = []
    for n, line in enumerate(lines, start=1):
        line = line.strip()
        if not line:
            continue
        try:
            out.append(parse_record(json.loads(line)))
        except json.JSONDecodeError as e:
            raise GpuCostError(f"line {n}: not JSON ({e.msg})") from None
    return out


def _group(records: Sequence[dict]) -> dict:
    video_s = sum(float(r["videoSeconds"]) for r in records)
    gpu_s = sum(int(r["gpuSeconds"]) for r in records)
    per_hour = [float(r["gpuSecondsPerVideoHour"]) for r in records]
    pooled = gpu_s / video_s * 3600 if video_s else 0.0
    return {
        "runs": len(records),
        "videoHours": round(video_s / 3600, 3),
        "gpuSeconds": gpu_s,
        "pooledGpuSecondsPerVideoHour": round(pooled, 1),
        "medianGpuSecondsPerVideoHour": round(statistics.median(per_hour), 1) if per_hour else 0.0,
        "worstGpuSecondsPerVideoHour": round(max(per_hour), 1) if per_hour else 0.0,
        "vsPlanning": round(pooled / PLANNING_GPU_SECONDS_PER_VIDEO_HOUR, 2) if pooled else None,
    }


def summarise(records: Sequence[dict]) -> dict:
    """Pool the GPU runs (by device and GPU model, then overall); CPU runs are listed apart."""
    gpu = [r for r in records if r.get("isGpuMeasurement")]
    other = [r for r in records if not r.get("isGpuMeasurement")]
    by_device: dict[str, list[dict]] = {}
    for r in gpu:
        by_device.setdefault(f"{r['device']}:{r.get('gpuModel') or 'unknown'}", []).append(r)
    return {
        "planningGpuSecondsPerVideoHour": PLANNING_GPU_SECONDS_PER_VIDEO_HOUR,
        "gpu": _group(gpu) if gpu else None,
        "byDevice": {k: _group(v) for k, v in sorted(by_device.items())},
        "notGpu": {"runs": len(other), "labels": sorted(r["label"] for r in other)},
        "runs": [
            {
                k: r.get(k)
                for k in ("label", "weights", "device", "gpuModel", "videoSeconds", "width", "height",
                          "analysisFps", "gpuSeconds", "gpuSecondsPerVideoHour", "calibrated")
            }
            for r in records
        ],
    }  # fmt: skip


def markdown(summary: dict) -> str:
    """The table for the results template (numbers and labels only)."""
    lines = ["## GPU seconds per video hour", ""]
    g = summary.get("gpu")
    plan = summary["planningGpuSecondsPerVideoHour"]
    if g:
        lines += [
            f"- GPU runs: {g['runs']}, video hours: {g['videoHours']}",
            f"- Pooled: **{g['pooledGpuSecondsPerVideoHour']:,.0f} GPU seconds per video hour** "
            f"({g['vsPlanning']} x the planning figure of {plan:,.0f})",
            f"- Median run: {g['medianGpuSecondsPerVideoHour']:,.0f}; worst run: {g['worstGpuSecondsPerVideoHour']:,.0f}",
        ]
    else:
        lines.append("- No GPU run recorded yet: this is not a GPU measurement.")
    if summary["notGpu"]["runs"]:
        lines.append(f"- Runs not on a GPU (not counted): {', '.join(summary['notGpu']['labels'])}")
    lines += ["", "| Device | Runs | Video hours | Pooled | Median | Worst |", "| --- | ---: | ---: | ---: | ---: | ---: |"]
    for dev, d in summary["byDevice"].items():
        lines.append(
            f"| {dev} | {d['runs']} | {d['videoHours']} | {d['pooledGpuSecondsPerVideoHour']:,.0f} | "
            f"{d['medianGpuSecondsPerVideoHour']:,.0f} | {d['worstGpuSecondsPerVideoHour']:,.0f} |"
        )
    lines += [
        "",
        "| Run | Weights | Device | Video s | Size | Fps | GPU s | GPU s / video h | Calibrated |",
        "| --- | --- | --- | ---: | --- | ---: | ---: | ---: | --- |",
    ]
    for r in summary["runs"]:
        lines.append(
            f"| {r['label']} | {r.get('weights') or '-'} | {r['device']} | {r['videoSeconds']:,.0f} | "
            f"{r['width']}x{r['height']} | {r['analysisFps']:g} | {r['gpuSeconds']:,} | "
            f"{r['gpuSecondsPerVideoHour']:,.0f} | {'yes' if r['calibrated'] else 'no'} |"
        )
    return "\n".join(lines) + "\n"


def _gpu_model() -> Optional[str]:
    try:
        import torch

        if torch.cuda.is_available():
            return str(torch.cuda.get_device_name(0))
    except Exception:  # noqa: BLE001 - the model name is a nicety, never a reason to fail
        return None
    return None


def measure(job_path: str, video_path: str, label: str, weights_path: str, weights_tag: Optional[str]) -> dict:
    """Run the real pipeline once over a local video and return the record (the result is dropped)."""
    from ..main import run_job
    from ..real import RunReport

    check_label(label)
    with open(job_path, encoding="utf-8") as fh:
        spec = json.load(fh)
    spec["detector"] = "rf-detr"
    spec["videoPath"] = video_path
    report = RunReport()
    t0 = time.monotonic()
    result = run_job(spec, report=report, weights_path=weights_path)
    wall_s = time.monotonic() - t0
    del result
    return make_record(label, report.as_dict(), wall_s, gpu_model=_gpu_model(), weights=weights_tag)


def cli(argv: Optional[list[str]] = None) -> int:
    """``run`` measures one video, ``summary`` pools the recorded runs."""
    ap = argparse.ArgumentParser(description="GPU seconds per video hour (analysis machine only)")
    sub = ap.add_subparsers(dest="cmd", required=True)
    run = sub.add_parser("run", help="measure one video with the real pipeline (local ML venv)")
    run.add_argument("--job", required=True, help="job spec JSON (pitch, fps, calibration, squad numbers)")
    run.add_argument("--video", required=True, help="the local consented video (never recorded)")
    run.add_argument("--label", required=True, help="short label such as oryx-match-1")
    run.add_argument("--weights", required=True, help="local weights file")
    run.add_argument("--weights-tag", default=None, help="v1 or v2, recorded instead of the path")
    run.add_argument("--out", required=True, help="JSON lines file to append the record to")
    summ = sub.add_parser("summary", help="pool the recorded runs")
    summ.add_argument("--records", required=True)
    summ.add_argument("--json", dest="json_out", default=None)
    summ.add_argument("--markdown", default=None)
    args = ap.parse_args(argv)
    try:
        if args.cmd == "run":
            rec = measure(args.job, args.video, args.label, args.weights, args.weights_tag)
            with open(args.out, "a", encoding="utf-8") as fh:
                fh.write(json.dumps(rec, sort_keys=True) + "\n")
            print(f"{rec['label']}: {rec['gpuSeconds']} GPU s for {rec['videoSeconds']} s of video "
                  f"= {rec['gpuSecondsPerVideoHour']:,.0f} per video hour on {rec['device']}")  # fmt: skip
            if not rec["isGpuMeasurement"]:
                print("note: not run on a GPU; this record is not counted as a GPU measurement", file=sys.stderr)
            return 0
        with open(args.records, encoding="utf-8") as fh:
            summary = summarise(read_records(fh))
        text = markdown(summary)
        if args.json_out:
            with open(args.json_out, "w", encoding="utf-8") as fh:
                fh.write(json.dumps(summary, indent=2) + "\n")
        if args.markdown:
            with open(args.markdown, "w", encoding="utf-8") as fh:
                fh.write(text)
        else:
            sys.stdout.write(text)
        return 0
    except GpuCostError as e:
        print(f"refused: {e}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    raise SystemExit(cli())
