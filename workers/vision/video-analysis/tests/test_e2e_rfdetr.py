"""Opt-in end to end run of the real pipeline on this machine (runner "rfdetr").

Skipped unless all of these exist (none of them is ever committed):
- the generic RF-DETR Small COCO weights (the default register record, ADR 0073; its SHA-256 is
  checked): ``ACADEMORIX_RFDETR_WEIGHTS`` or
  ``~/.cache/academorix/video-models/rfdetr-small-coco/rf-detr-small.pth``;
- the PaddleOCR recogniser: ``ACADEMORIX_PADDLEOCR_REC_DIR`` or
  ``~/.cache/academorix/video-models/paddleocr/PP-OCRv5_mobile_rec_infer``;
- the adult-football sample: ``ACADEMORIX_VIDEO_SAMPLE`` or
  ``~/.cache/academorix/video-samples/sample-adult-football-17s.webm`` (licence next to it);
- the ML packages (rfdetr, supervision, paddleocr) and ffmpeg.

It writes the run report (frames/second, detections per class, tracking stability) next to the
sample as ``last-run-report.json`` so the numbers in the ADR can be re-measured.
"""

from __future__ import annotations

import importlib.util
import json
import os
import shutil
from pathlib import Path

import pytest

CACHE = Path.home() / ".cache" / "academorix"
WEIGHTS = Path(os.environ.get("ACADEMORIX_RFDETR_WEIGHTS", CACHE / "video-models/rfdetr-small-coco/rf-detr-small.pth"))
SAMPLE = Path(os.environ.get("ACADEMORIX_VIDEO_SAMPLE", CACHE / "video-samples/sample-adult-football-17s.webm"))
OCR_DIR = Path(
    os.environ.get("ACADEMORIX_PADDLEOCR_REC_DIR", CACHE / "video-models/paddleocr/PP-OCRv5_mobile_rec_infer")
)
MISSING = [
    name
    for name, ok in (
        ("weights", WEIGHTS.is_file()),
        ("sample", SAMPLE.is_file()),
        ("ocr model", (OCR_DIR / "inference.yml").is_file()),
        ("ffmpeg", shutil.which("ffmpeg") is not None and shutil.which("ffprobe") is not None),
        *((m, importlib.util.find_spec(m) is not None) for m in ("rfdetr", "supervision", "paddleocr")),
    )
    if not ok
]

pytestmark = pytest.mark.skipif(bool(MISSING), reason=f"opt-in e2e: missing {', '.join(MISSING)}")

# An approximate hand calibration of the sample's camera (Stade de France, 105 x 68 m): the far
# touchline at the left goal line and at halfway, the left goal mouth and the centre spot.
SAMPLE_CALIBRATION = [
    {"u": 150 / 1920, "v": 752 / 1080, "xM": 0.0, "yM": 0.0},
    {"u": 1150 / 1920, "v": 722 / 1080, "xM": 52.5, "yM": 0.0},
    {"u": 345 / 1920, "v": 800 / 1080, "xM": 0.0, "yM": 34.0},
    {"u": 1150 / 1920, "v": 770 / 1080, "xM": 52.5, "yM": 34.0},
]


def test_real_pipeline_on_the_sample():
    from worker.main import run_job
    from worker.real import RunReport
    from worker.schema import VideoResultV1

    report = RunReport()
    spec = {
        "jobId": "vjb_e2e",
        "objectKey": "local-sample",
        "analysisFps": 5,
        "pitch": {"lengthM": 105, "widthM": 68},
        "detector": "rf-detr",
        "videoPath": str(SAMPLE),
        "speeds": {"highSpeedMps": 5.5, "sprintMps": 7.0, "sprintMinS": 1.0, "involvementRadiusM": 1.5},
        "heatmap": {"cols": 12, "rows": 8},
        "calibration": {"points": SAMPLE_CALIBRATION},
        "squadNumbers": list(range(1, 24)),
        "ourSide": "home",
    }
    result = run_job(spec, report=report, weights_path=str(WEIGHTS))
    VideoResultV1.model_validate(result)
    rep = report.as_dict()
    # How many tracks carry a number confident enough for development (FAMILY_CONFIDENCE, 0.7):
    # only those can become a reading, and from there a PlayerCard suggestion.
    top = [m for m in result["metrics"] if m["metric"] == "top_speed_mps"]
    rep["metricConfidence"] = {
        "tracks": len(top),
        "atLeast07": sum(1 for m in top if m["confidence"] >= 0.7),
        "max": max((m["confidence"] for m in top), default=0.0),
    }
    (SAMPLE.parent / "last-run-report.json").write_text(json.dumps(rep, indent=2) + "\n", encoding="utf-8")
    assert result["runner"] == "rfdetr"
    assert rep["frames"] >= 5 * 15
    assert rep["detections"]["player"] > rep["frames"] * 5  # a wide shot shows many players
    assert result["tracks"], "tracking kept no track"
    assert any(m["metric"] == "minutes_on_pitch" for m in result["metrics"])
    assert result.get("heatmaps")
    # No field outside the schema: no crop, face, embedding or athlete id.
    assert "athleteId" not in json.dumps(result)
