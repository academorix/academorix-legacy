"""The CPU detector backends (worker/detectors/backends.py, ADR 0073), without torch or a model.

Checks: the backend and thread settings are validated before anything loads (an unknown backend
never reads the weights file); every exported backend has a parity bar and ``onnx`` is held to
PyTorch exactly; the export goes into the given private directory, INT8 is the dynamic ONNX
Runtime path on MatMul / Gemm only (no calibration frames); the run report times decoding and
the detector's preparation. Synthetic values only: no frame of anyone, no weights file.
"""

from __future__ import annotations

import os
import stat
from pathlib import Path

import pytest

from worker.detectors import backends as B
from worker.detectors.rfdetr import RfDetrDetector
from worker.real import RunReport, _timed_frames


def test_the_default_backend_is_torch_and_every_value_is_checked():
    assert B.configured_backend({}) == "torch" == B.DEFAULT_BACKEND
    for b in B.BACKENDS:
        assert B.configured_backend({B.BACKEND_ENV: f"  {b.upper()} "}) == b
    for bad in ("tensorrt", "onnx-int4", "cuda", "../onnx"):
        with pytest.raises(B.BackendRefused, match="not one of"):
            B.configured_backend({B.BACKEND_ENV: bad})


def test_threads_default_to_the_cpus_this_process_may_use_and_are_bounded():
    assert 1 <= B.cpu_threads({}) <= B.MAX_THREADS
    assert B.cpu_threads({B.THREADS_ENV: "8"}) == 8
    for bad in ("0", "65", "-1", "eight", "8.5"):
        with pytest.raises(B.BackendRefused, match="ACADEMORIX_CPU_THREADS"):
            B.cpu_threads({B.THREADS_ENV: bad})


def test_the_device_can_only_be_pinned_to_the_cpu():
    assert B.cpu_only({}) is False
    assert B.cpu_only({B.DEVICE_ENV: "CPU"}) is True
    for bad in ("cuda", "mps", "gpu"):
        with pytest.raises(B.BackendRefused):
            B.cpu_only({B.DEVICE_ENV: bad})


def test_every_exported_backend_has_a_parity_bar():
    assert set(B.PARITY) == set(B.BACKENDS) - {"torch"}
    # The fp32 ONNX graph is the same model: every detection, scores within 0.01.
    assert B.PARITY["onnx"].min_match_rate == 1.0 and B.PARITY["onnx"].max_score_diff <= 0.01
    for name, p in B.PARITY.items():
        assert 0.8 <= p.min_match_rate <= 1.0, name
        assert 0 < p.max_score_diff <= 0.2, name
        assert p.min_iou >= 0.7 and p.other_threshold < p.ref_threshold, name


class FakeModel:
    """Stands in for rfdetr.RFDETRSmall: records its export calls and writes an empty file."""

    def __init__(self):
        self.calls = []

    def export(self, output_dir, format, verbose):
        self.calls.append((output_dir, format, verbose))
        os.makedirs(output_dir, exist_ok=True)
        path = Path(output_dir) / ("rfdetr-small.xml" if format == "openvino" else "rfdetr-small.onnx")
        path.write_bytes(b"")
        return path


def test_exports_go_into_the_given_private_directory(tmp_path):
    m = FakeModel()
    out = tmp_path / "job"
    onnx = B.export_artifact(m, "onnx", str(out))
    ov = B.export_artifact(m, "openvino", str(out))
    assert onnx.parent.parent == out and ov.parent.parent == out
    assert stat.S_IMODE(os.stat(out).st_mode) == 0o700
    assert [c[1] for c in m.calls] == ["onnx", "openvino"] and not any(c[2] for c in m.calls)


def test_int8_is_dynamic_on_matmul_only_and_needs_no_frames(tmp_path, monkeypatch):
    seen = {}

    def quantize(src, dst):
        seen.update(src=src, dst=dst)
        return dst

    monkeypatch.setattr(B, "quantize_int8", quantize)
    m = FakeModel()
    path = B.export_artifact(m, "onnx-int8", str(tmp_path))
    assert path == seen["dst"] and seen["src"].name == "rfdetr-small.onnx"
    # One fp32 export, no calibration data anywhere in the call.
    assert [c[1] for c in m.calls] == ["onnx"]
    assert B.INT8_OP_TYPES == ("MatMul", "Gemm")


def test_torch_and_unknown_backends_have_no_artifact_or_runtime(tmp_path):
    for bad in ("torch", "tensorrt"):
        with pytest.raises(B.BackendRefused):
            B.export_artifact(FakeModel(), bad, str(tmp_path))
        with pytest.raises(B.BackendRefused):
            B.ExportedRuntime(bad, tmp_path / "x.onnx", 512, 8)


def test_an_unknown_backend_is_refused_before_the_weights_are_read(tmp_path):
    missing = str(tmp_path / "no-such-weights.pth")
    with pytest.raises(B.BackendRefused):
        RfDetrDetector(weights_path=missing, backend="tensorrt")


def test_the_run_report_times_decoding_and_preparation():
    rep = RunReport()
    frames = list(_timed_frames(iter([1, 2, 3]), rep))
    assert frames == [1, 2, 3] and rep.decode_s >= 0
    rep.backend, rep.prepare_s, rep.frames, rep.wall_s, rep.duration_s = "onnx", 4.0, 85, 20.0, 17.0
    d = rep.as_dict()
    assert d["backend"] == "onnx"
    assert set(d["stageSeconds"]) == {"prepare", "decode", "detect", "track", "ocr"}
    assert "decodeFramesPerSecond" in d
