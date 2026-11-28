"""Export parity: every CPU backend against PyTorch, on synthetic frames (ADR 0073).

Opt-in, like ``test_e2e_rfdetr.py``: skipped unless all of these exist (none is ever committed):

- the generic RF-DETR Small COCO weights (SHA-256 checked by the detector):
  ``ACADEMORIX_RFDETR_WEIGHTS`` or ``~/.cache/academorix/video-models/rfdetr-small-coco/rf-detr-small.pth``;
- the CPU packages of ``requirements-cpu.txt``: torch, rfdetr, onnxruntime, openvino.

The frames are drawn here: a green pitch, a halfway line and figure-like blocks (head, kit, legs)
with noise. No footage of anyone is read. For each backend the detector is built exactly as a job
builds it (weights check, PyTorch model, export into a private temporary directory, the runtime),
and its decoded detections are matched to PyTorch's on the same frame: same class, IoU >= the bar,
score within the bar (``backends.PARITY``). The measured match rate and largest score difference
are printed (``pytest -s``) so the bars in ``backends.py`` can be checked against them.
"""

from __future__ import annotations

import importlib.util
import os
from pathlib import Path

import numpy as np
import pytest

from worker.detectors import backends as B

CACHE = Path.home() / ".cache" / "academorix"
WEIGHTS = Path(
    os.environ.get("ACADEMORIX_RFDETR_WEIGHTS", CACHE / "video-models/rfdetr-small-coco/rf-detr-small.pth")
)
MISSING = [
    name
    for name, ok in (
        ("weights", WEIGHTS.is_file()),
        *((m, importlib.util.find_spec(m) is not None) for m in ("torch", "rfdetr", "onnxruntime", "openvino")),
    )
    if not ok
]
pytestmark = pytest.mark.skipif(bool(MISSING), reason=f"opt-in parity: missing {', '.join(MISSING)}")

SCENES = 8


def scene(rng: np.random.Generator, h: int = 720, w: int = 1280) -> np.ndarray:
    """A synthetic frame: pitch green, a white line, ten figure-like blocks, mild noise."""
    img = np.zeros((h, w, 3), np.uint8)
    img[:] = (52, 128, 60)
    img[h // 2 - 2 : h // 2 + 2, :] = 230
    for _ in range(10):
        x, y = int(rng.integers(20, w - 60)), int(rng.integers(60, h - 160))
        img[y : y + 22, x + 12 : x + 30] = (200, 160, 130)
        img[y + 22 : y + 80, x + 4 : x + 38] = rng.integers(0, 255, 3)
        img[y + 80 : y + 130, x + 8 : x + 18] = 30
        img[y + 80 : y + 130, x + 24 : x + 34] = 30
    return np.clip(img.astype(int) + rng.integers(-12, 12, img.shape), 0, 255).astype(np.uint8)


def box_area(x: np.ndarray) -> np.ndarray:
    return (x[:, 2:] - x[:, :2]).prod(-1)


def iou(a: np.ndarray, b: np.ndarray) -> np.ndarray:
    lt = np.maximum(a[:, None, :2], b[None, :, :2])
    rb = np.minimum(a[:, None, 2:], b[None, :, 2:])
    inter = np.clip(rb - lt, 0, None).prod(-1)
    return inter / (box_area(a)[:, None] + box_area(b)[None] - inter + 1e-9)


def match(ref, other, bar: B.Parity) -> tuple[int, int, float]:
    """(reference detections, matched, largest score difference among the matched)."""
    keep = ref.confidence > bar.ref_threshold
    rx, rc, rs = ref.xyxy[keep], ref.class_id[keep], ref.confidence[keep]
    if not len(rx):
        return 0, 0, 0.0
    if not len(other.xyxy):
        return len(rx), 0, 0.0
    m = iou(rx, other.xyxy)
    hit, worst = 0, 0.0
    for i in range(len(rx)):
        same = np.where(other.class_id == rc[i], m[i], -1.0)
        j = int(np.argmax(same))
        if same[j] >= bar.min_iou:
            hit += 1
            worst = max(worst, abs(float(other.confidence[j]) - float(rs[i])))
    return len(rx), hit, worst


@pytest.fixture(scope="module")
def frames():
    rng = np.random.default_rng(20261127)
    return [scene(rng) for _ in range(SCENES)]


@pytest.fixture(scope="module")
def reference(frames):
    os.environ.setdefault(B.THREADS_ENV, "8")
    from worker.detectors.rfdetr import RfDetrDetector

    os.environ[B.DEVICE_ENV] = "cpu"
    det = RfDetrDetector(weights_path=str(WEIGHTS), backend="torch")
    assert det.device == "cpu" and det.runtime is None
    return [det.model.predict(f, threshold=0.05) for f in frames]


@pytest.mark.parametrize("backend", ["onnx", "onnx-int8", "openvino"])
def test_backend_matches_pytorch_on_synthetic_frames(backend, frames, reference):
    from worker.detectors.rfdetr import RfDetrDetector

    bar = B.PARITY[backend]
    det = RfDetrDetector(weights_path=str(WEIGHTS), backend=backend)
    try:
        assert det.runtime is not None and det.device == "cpu" and det.name.endswith(backend)
        export_dir = det._export_dir.name
        assert os.path.isdir(export_dir) and (os.stat(export_dir).st_mode & 0o077) == 0
        total = hit = 0
        worst = 0.0
        for f, ref in zip(frames, reference):
            n, h, w = match(ref, det.runtime.predict(f, threshold=bar.other_threshold), bar)
            total, hit, worst = total + n, hit + h, max(worst, w)
            # The detector's own path (class map, thresholds, kit colour) runs on the same frame.
            assert all(d.cls in ("player", "ball") for d in det.detect(_frame(f)))
        print(f"\nparity {backend}: {hit}/{total} matched, largest score difference {worst:.4f}")
        assert total >= 5 * SCENES, "the synthetic frames produced too few reference detections"
        assert hit / total >= bar.min_match_rate
        assert worst <= bar.max_score_diff
    finally:
        det.close()
    assert not os.path.exists(export_dir), "the exported artifact is removed on close"


def _frame(pixels: np.ndarray):
    from worker.detectors.base import Frame

    return Frame(index=0, t_ms=0, width=pixels.shape[1], height=pixels.shape[0], pixels=pixels)
