"""CPU detector backends for the Doha engine (ADR 0073): how the verified RF-DETR model is run.

The weights stay a register record (``weights.py``) and are checked (SHA-256, ``weights_only``)
before anything here runs. A backend only decides how the same, verified model is executed:

| backend     | what runs                                                        | parity (synthetic frames)   |
| ----------- | ---------------------------------------------------------------- | --------------------------- |
| ``torch``   | PyTorch, as ``RfDetrDetector`` always has (the default)          | the reference               |
| ``onnx``    | rfdetr's own ONNX export, run by ONNX Runtime on the CPU         | ``PARITY["onnx"]``          |
| ``onnx-int8`` | that ONNX graph with INT8 weights on MatMul / Gemm only (ONNX Runtime dynamic quantisation: activations stay float, no calibration data) | ``PARITY["onnx-int8"]`` |
| ``openvino`` | rfdetr's own OpenVINO export, CPU plugin, bf16 compute hint (Intel AMX where the CPU has it, f32 otherwise) | ``PARITY["openvino"]`` |

- **The artifact is made at job start** from the verified checkpoint, into the job's own temporary
  directory, and deleted with it. Nothing derived from the weights is stored, shipped or downloaded,
  so the provenance chain is the register's SHA-256 and nothing else.
- **Static INT8 is not offered.** rfdetr's static QDQ quantisation needs representative calibration
  frames; calibrating on academy footage is not allowed before its own consent purpose and DPIA row
  (ADR 0073), and on synthetic frames it failed parity badly even when calibrated on frames like the
  ones it was tested on (27 Nov 2026, build box 1: 1 of 33 reference detections matched). The
  dynamic INT8 path needs no frames at all.
- **Selection** is configuration: ``ACADEMORIX_DETECTOR_BACKEND`` (default ``torch``), the CPU
  threads ``ACADEMORIX_CPU_THREADS`` (default: the CPUs this process may use) and
  ``ACADEMORIX_DETECTOR_DEVICE=cpu`` (PyTorch on the CPU even where an accelerator exists). An
  unknown value is refused before any model is built.
- Pre- and post-processing are rfdetr's public helpers (``preprocess_to_nchw``,
  ``decode_detections``), which reproduce ``RFDETR.predict`` step for step; the parity test checks
  every backend against PyTorch on synthetic frames (``detectors/__tests__/export_parity_test.py``).

Speed is unmeasured until the CPU benchmark runs on the licensed adult clip of ADR 0042
(``worker/evaluation/cpu_bench.py``; runbook ``apps/academorix/help/src/internal/runbooks/video-worker.md``).
"""

from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Mapping, Optional

BACKEND_ENV = "ACADEMORIX_DETECTOR_BACKEND"
THREADS_ENV = "ACADEMORIX_CPU_THREADS"
#: "cpu" keeps the ``torch`` backend on the CPU even where MPS or CUDA exists (the CPU image and the
#: CPU benchmark set it); unset = the accelerator ``device_name`` finds.
DEVICE_ENV = "ACADEMORIX_DETECTOR_DEVICE"
BACKENDS = ("torch", "onnx", "onnx-int8", "openvino")
DEFAULT_BACKEND = "torch"
MAX_THREADS = 64
#: The ops ONNX Runtime quantises in ``onnx-int8`` (everything else stays float).
INT8_OP_TYPES = ("MatMul", "Gemm")


class BackendRefused(ValueError):
    """The configured backend (or thread count) is not one the worker runs."""


@dataclass(frozen=True)
class Parity:
    """How close a backend's detections must be to PyTorch's on the same synthetic frame.

    A reference detection (PyTorch, score above ``ref_threshold``) is matched when the backend has a
    detection of the same class at IoU >= ``min_iou`` (scored above ``other_threshold``). Over the
    test's frames, at least ``min_match_rate`` of the reference detections must match and no matched
    score may differ by more than ``max_score_diff``.

    The bars come from the first measurement (``detectors/__tests__/export_parity_test.py`` on build box 1, 27 Nov
    2026: Xeon Platinum 8488C, 8 threads, rfdetr 1.12.1, the generic COCO Small weights, 8
    synthetic scenes, 169 reference detections): onnx matched 169 / 169, largest score difference
    0.0002; openvino (bf16 hint) 169 / 169, 0.072; onnx-int8 (dynamic) 165 / 169 (97.6 %), 0.129.
    Each bar leaves a margin over that measurement and is not loosened to pass. Parity is not
    speed and not accuracy on real footage: both are measured separately.
    """

    min_match_rate: float
    max_score_diff: float
    min_iou: float = 0.7
    ref_threshold: float = 0.1
    other_threshold: float = 0.05


PARITY: Mapping[str, Parity] = {
    "onnx": Parity(min_match_rate=1.0, max_score_diff=0.01),
    "openvino": Parity(min_match_rate=0.95, max_score_diff=0.12),
    "onnx-int8": Parity(min_match_rate=0.85, max_score_diff=0.2),
}


def configured_backend(env: Optional[Mapping[str, str]] = None) -> str:
    """The backend named by ``ACADEMORIX_DETECTOR_BACKEND`` (``torch`` when unset)."""
    e = os.environ if env is None else env
    v = (e.get(BACKEND_ENV) or "").strip().lower() or DEFAULT_BACKEND
    if v not in BACKENDS:
        raise BackendRefused(f"detector backend {v[:20]!r} is not one of {', '.join(BACKENDS)}")
    return v


def cpu_only(env: Optional[Mapping[str, str]] = None) -> bool:
    """Whether ``ACADEMORIX_DETECTOR_DEVICE`` pins the detector to the CPU (only "cpu" is accepted)."""
    e = os.environ if env is None else env
    v = (e.get(DEVICE_ENV) or "").strip().lower()
    if v not in ("", "cpu"):
        raise BackendRefused(f"{DEVICE_ENV} may only be cpu")
    return v == "cpu"


def _usable_cpus() -> int:
    try:
        return len(os.sched_getaffinity(0))
    except (AttributeError, OSError):  # not Linux (a developer Mac)
        return os.cpu_count() or 1


def cpu_threads(env: Optional[Mapping[str, str]] = None) -> int:
    """Threads for the detector runtime: ``ACADEMORIX_CPU_THREADS`` or the CPUs this process may use.

    Set explicitly so ONNX Runtime never pins threads to CPUs outside the container's share (a Cloud
    Run task sees only its own vCPUs)."""
    e = os.environ if env is None else env
    raw = (e.get(THREADS_ENV) or "").strip()
    if not raw:
        return max(1, min(MAX_THREADS, _usable_cpus()))
    if not raw.isdigit() or not 1 <= int(raw) <= MAX_THREADS:
        raise BackendRefused(f"{THREADS_ENV} must be a whole number from 1 to {MAX_THREADS}")
    return int(raw)


def export_artifact(model: Any, backend: str, out_dir: str) -> Path:
    """Write the backend's artifact for an ``rfdetr`` model (already built from verified weights).

    ``model`` is an ``rfdetr.RFDETRSmall`` (its ``export``); ``out_dir`` is the job's own temporary
    directory. Returns the file the runtime opens."""
    if backend not in BACKENDS or backend == "torch":
        raise BackendRefused(f"detector backend {backend!r} has no exported artifact")
    os.makedirs(out_dir, mode=0o700, exist_ok=True)
    if backend == "openvino":
        return Path(model.export(output_dir=os.path.join(out_dir, "openvino"), format="openvino", verbose=False))
    fp32 = Path(model.export(output_dir=os.path.join(out_dir, "onnx"), format="onnx", verbose=False))
    if backend == "onnx":
        return fp32
    return quantize_int8(fp32, Path(out_dir) / "onnx-int8" / "model_int8.onnx")


def quantize_int8(src: Path, dst: Path) -> Path:
    """INT8 weights on MatMul / Gemm, activations in float (ONNX Runtime dynamic quantisation).

    Per-tensor weights (rfdetr reports per-channel weights failing to load for its graph)."""
    from onnxruntime.quantization import QuantType, quantize_dynamic

    dst.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    quantize_dynamic(
        model_input=str(src),
        model_output=str(dst),
        op_types_to_quantize=list(INT8_OP_TYPES),
        weight_type=QuantType.QInt8,
        per_channel=False,
    )
    return dst


@dataclass(frozen=True)
class RawDetections:
    """One frame's decoded detections in pixels (what ``RFDETR.predict`` returns, without supervision)."""

    xyxy: Any
    confidence: Any
    class_id: Any


class ExportedRuntime:
    """Runs an exported artifact on the CPU: rfdetr's preprocessing, the runtime, rfdetr's decoding."""

    def __init__(self, backend: str, artifact: Path, resolution: int, threads: int):
        if backend not in ("onnx", "onnx-int8", "openvino"):
            raise BackendRefused(f"detector backend {backend!r} is not an exported runtime")
        self.backend = backend
        self.resolution = int(resolution)
        if backend == "openvino":
            import openvino as ov

            core = ov.Core()
            compiled = core.compile_model(
                core.read_model(str(artifact)),
                "CPU",
                # bf16 where the CPU computes it natively (AMX / AVX-512 BF16), f32 otherwise.
                {"INFERENCE_PRECISION_HINT": "bf16", "INFERENCE_NUM_THREADS": int(threads)},
            )
            self._run = lambda x: _two(compiled(x))
        else:
            import onnxruntime as ort

            so = ort.SessionOptions()
            so.intra_op_num_threads = int(threads)
            so.inter_op_num_threads = 1
            so.log_severity_level = 3
            session = ort.InferenceSession(str(artifact), so, providers=["CPUExecutionProvider"])
            name = session.get_inputs()[0].name
            self._run = lambda x: tuple(session.run(None, {name: x}))

    def raw(self, nchw) -> tuple[Any, Any]:
        """(boxes cxcywh, logits) for one preprocessed (1, 3, R, R) frame."""
        boxes, logits = self._run(nchw)
        return boxes, logits

    def predict(self, pixels, threshold: float) -> RawDetections:
        """Detect on one RGB frame with the exported model; boxes above ``threshold``."""
        from PIL import Image
        from rfdetr.export.inference import decode_detections, preprocess_to_nchw

        h, w = pixels.shape[0], pixels.shape[1]
        x = preprocess_to_nchw(Image.fromarray(pixels), self.resolution, self.resolution)
        boxes, logits = self.raw(x)
        d = decode_detections(boxes[0], logits[0], (w, h), threshold=threshold)
        return RawDetections(xyxy=d.xyxy, confidence=d.confidence, class_id=d.class_id)


def _two(result: Any) -> tuple[Any, Any]:
    """OpenVINO's result as (boxes, logits), in the exported output order (``dets``, ``labels``)."""
    return result[0], result[1]
