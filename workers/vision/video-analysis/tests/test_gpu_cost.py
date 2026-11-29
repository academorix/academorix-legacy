"""GPU seconds per video hour (ACA-874): records and summary from run reports, no model, no video."""

from __future__ import annotations

import json

import pytest

from worker.evaluation.gpu_cost import (
    PLANNING_GPU_SECONDS_PER_VIDEO_HOUR,
    GpuCostError,
    check_label,
    cli,
    make_record,
    markdown,
    read_records,
    summarise,
)


def report(duration_s=600.0, device="cuda", wall=500.0, calibrated=True):
    return {
        "device": device,
        "frames": int(duration_s * 5),
        "analysisFps": 5.0,
        "video": {"width": 1920, "height": 1080, "durationS": duration_s},
        "wallS": wall,
        "stageSeconds": {"detect": wall * 0.7, "track": 10.0, "ocr": 40.0},
        "detections": {"player": 1000},
        "calibrated": calibrated,
    }


def test_record_rounds_up_like_batch_and_scales_to_an_hour():
    rec = make_record("oryx-match-1", report(600), 899.2, gpu_model="NVIDIA L4", weights="v1")
    assert rec["gpuSeconds"] == 900
    assert rec["gpuSecondsPerVideoHour"] == 5400.0
    assert rec["isGpuMeasurement"] is True
    assert rec["gpuModel"] == "NVIDIA L4"
    assert rec["width"] == 1920 and rec["frames"] == 3000


def test_record_holds_no_path_or_person_fields():
    rec = make_record("oryx-match-1", report(), 10.0)
    text = json.dumps(rec)
    assert "detections" not in rec and "tracks" not in text and "/" not in rec["label"]


@pytest.mark.parametrize("bad", ["", "Oryx Match", "../clip", "clip.mp4", "a" * 41, "/home/x/clip"])
def test_labels_that_could_be_paths_or_names_are_refused(bad):
    with pytest.raises(GpuCostError):
        check_label(bad)


def test_weights_tag_is_never_a_path():
    with pytest.raises(GpuCostError):
        make_record("oryx-match-1", report(), 10.0, weights="/models/v1/weights.pt")


def test_cpu_run_is_kept_but_not_a_gpu_measurement():
    rec = make_record("oryx-match-1", report(device="cpu"), 3000.0, gpu_model="ignored")
    assert rec["isGpuMeasurement"] is False and rec["gpuModel"] is None
    s = summarise([rec])
    assert s["gpu"] is None and s["notGpu"]["labels"] == ["oryx-match-1"]
    assert "not a GPU measurement" in markdown(s)


def test_summary_pools_by_video_time_not_by_run():
    a = make_record("oryx-match-1", report(3600), 3600.0, gpu_model="NVIDIA L4")  # 3,600 / h
    b = make_record("oryx-match-2", report(600), 1200.0, gpu_model="NVIDIA L4")  # 7,200 / h
    s = summarise([a, b])
    g = s["gpu"]
    assert g["runs"] == 2
    assert g["pooledGpuSecondsPerVideoHour"] == round(4800 / 4200 * 3600, 1)
    assert g["medianGpuSecondsPerVideoHour"] == 5400.0
    assert g["worstGpuSecondsPerVideoHour"] == 7200.0
    assert g["vsPlanning"] == round(g["pooledGpuSecondsPerVideoHour"] / PLANNING_GPU_SECONDS_PER_VIDEO_HOUR, 2)
    assert list(s["byDevice"]) == ["cuda:NVIDIA L4"]


def test_read_records_refuses_extra_fields():
    rec = make_record("oryx-match-1", report(), 10.0)
    assert read_records([json.dumps(rec), ""]) == [rec]
    with pytest.raises(GpuCostError):
        read_records([json.dumps({**rec, "videoPath": "/x/clip.mp4"})])
    with pytest.raises(GpuCostError):
        read_records(["not json"])


def test_summary_cli_writes_markdown(tmp_path):
    path = tmp_path / "gpu-cost.jsonl"
    path.write_text(json.dumps(make_record("oryx-match-1", report(), 600.0, gpu_model="NVIDIA L4")) + "\n")
    md = tmp_path / "gpu-cost.md"
    assert cli(["summary", "--records", str(path), "--markdown", str(md)]) == 0
    text = md.read_text()
    assert "GPU seconds per video hour" in text and "oryx-match-1" in text and "3,600" in text
