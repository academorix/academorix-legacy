"""The CPU benchmark's refusals and arithmetic (worker/evaluation/cpu_bench.py, ADR 0073).

It runs only on the licensed adult clip of ADR 0042 (never academy footage): without the
acknowledgement flag and an existing licence file it refuses before anything loads. No video is
read here: the refusals and the estimate are checked with empty files and a synthetic report.
"""

from __future__ import annotations

import pytest

from worker.evaluation import cpu_bench as C

REPORT = {
    "frames": 85,
    "wallS": 34.0,
    "video": {"durationS": 17.0},
    "stageSeconds": {"prepare": 6.0, "decode": 2.0, "detect": 17.0, "track": 0.2, "ocr": 8.0},
}


def test_minutes_per_match_counts_the_preparation_once():
    # (34 - 6) / 17 s of work per video second, times 3600, plus 6 s once: 98.9 minutes.
    assert C.minutes_per_match(REPORT) == round((6 + 28 / 17 * 3600) / 60, 1)
    assert C.minutes_per_match({**REPORT, "wallS": 0}) is None
    assert C.minutes_per_match({**REPORT, "video": {"durationS": 0}}) is None


def test_frames_per_second_per_stage():
    fps = C.stage_fps(REPORT)
    assert fps["detect"] == 5.0 and fps["decode"] == 42.5 and "prepare" not in fps
    assert fps["whole"] == 2.5


def files(tmp_path):
    v, lic, w = tmp_path / "clip.webm", tmp_path / "LICENCE.txt", tmp_path / "w.pth"
    for f in (v, lic, w):
        f.write_bytes(b"")
    return v, lic, w


def args(v, lic, w, *extra):
    return C.parse(["--video", str(v), "--licence", str(lic), "--weights", str(w), *extra])


def test_it_refuses_without_the_licensed_adult_clip_acknowledgement(tmp_path):
    v, lic, w = files(tmp_path)
    with pytest.raises(SystemExit, match="licensed-adult-clip"):
        C.check_inputs(args(v, lic, w))
    C.check_inputs(args(v, lic, w, "--licensed-adult-clip"))


def test_it_refuses_a_missing_licence_video_or_weights_and_never_downloads(tmp_path):
    v, lic, w = files(tmp_path)
    with pytest.raises(SystemExit, match="licence"):
        C.check_inputs(args(v, tmp_path / "none", w, "--licensed-adult-clip"))
    with pytest.raises(SystemExit, match="nothing is downloaded"):
        C.check_inputs(args("https://example.test/clip.mp4", lic, w, "--licensed-adult-clip"))
    with pytest.raises(SystemExit, match="weights"):
        C.check_inputs(args(v, lic, tmp_path / "none.pth", "--licensed-adult-clip"))


def test_it_refuses_unknown_backends_and_thread_counts(tmp_path):
    v, lic, w = files(tmp_path)
    with pytest.raises(SystemExit, match="unknown backend"):
        C.check_inputs(args(v, lic, w, "--licensed-adult-clip", "--backends", "onnx,tensorrt"))
    with pytest.raises(SystemExit, match="threads"):
        C.check_inputs(args(v, lic, w, "--licensed-adult-clip", "--threads", "0"))
    a = args(v, lic, w, "--licensed-adult-clip", "--backends", "torch, onnx-int8")
    assert a.backends == ["torch", "onnx-int8"] and a.threads == 8


def test_the_report_line_is_numbers_only():
    line = C.summary("openvino", {**REPORT, "device": "cpu", "detections": {"player": 1700}})
    assert line["backend"] == "openvino" and line["estMinutesPer60MinMatch"] > 0
    assert set(line) == {
        "backend",
        "device",
        "frames",
        "stageSeconds",
        "framesPerSecond",
        "secondsPerVideoSecond",
        "estMinutesPer60MinMatch",
        "detections",
    }
