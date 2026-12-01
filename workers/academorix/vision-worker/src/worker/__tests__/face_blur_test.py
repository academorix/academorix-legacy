"""The Doha face-blur pass (worker/face_blur.py, ADR 0073 phase B) on synthetic frames only.

Checks: the versioned parameters hash to the value the service pins (blur-rules.test.ts), an
unknown version or changed parameters are refused, the head area of every person box is blurred and
nothing else, a head stays blurred between looks, the ball and a low-score box are not people, a
detector failure stops the pass before an unblurred frame is written, and the result carries counts
and hashes only. No real footage, no person: random pixels and made-up boxes.
"""

from __future__ import annotations

import copy
import hashlib
import json

import numpy as np
import pytest

from worker.detectors.base import Detection, Frame
from worker.face_blur import (
    BLUR_VERSIONS,
    BlurRefused,
    blur_result,
    check_spec,
    head_region,
    mosaic,
    params_sha256,
    run_face_blur,
)

#: The same value services/academorix/coaching/video-analysis/blur-rules.test.ts pins for face-blur-1.
FACE_BLUR_1_SHA256 = "58e0e9ed39c94a3530807d2d2d4e6e7ca9cbe801f67ecb9dbfffa2853c92afd4"
SPEC = {
    "blur": {
        "version": "face-blur-1",
        "params": copy.deepcopy(BLUR_VERSIONS["face-blur-1"]),
        "paramsSha256": FACE_BLUR_1_SHA256,
    }
}
W, H = 160, 120
PERSON = (40.0, 20.0, 80.0, 110.0)  # x1, y1, x2, y2: a 40 x 90 box


def frames(n: int, step_ms: int = 40, seed: int = 7):
    rng = np.random.default_rng(seed)
    return [
        Frame(index=i, t_ms=i * step_ms, width=W, height=H, pixels=rng.integers(0, 256, (H, W, 3), dtype=np.uint8))
        for i in range(n)
    ]


def test_face_blur_1_hashes_to_the_value_the_service_pins():
    assert params_sha256(BLUR_VERSIONS["face-blur-1"]) == FACE_BLUR_1_SHA256
    canonical = json.dumps(BLUR_VERSIONS["face-blur-1"], sort_keys=True, separators=(",", ":"))
    assert hashlib.sha256(canonical.encode()).hexdigest() == FACE_BLUR_1_SHA256
    p = check_spec(SPEC)
    assert (p.version, p.min_score, p.sample_ms, p.hold_ms, p.sha256) == (
        "face-blur-1",
        0.2,
        200,
        400,
        FACE_BLUR_1_SHA256,
    )


@pytest.mark.parametrize(
    "spec",
    [
        {},
        {"blur": None},
        {"blur": {**SPEC["blur"], "version": "face-blur-0"}},
        {"blur": {**SPEC["blur"], "params": {**SPEC["blur"]["params"], "headShare": 0.1}}},
        {"blur": {**SPEC["blur"], "params": {**SPEC["blur"]["params"], "extra": 1}}},
        {"blur": {**SPEC["blur"], "paramsSha256": "0" * 64}},
        {"blur": {k: v for k, v in SPEC["blur"].items() if k != "params"}},
    ],
)
def test_an_unknown_version_or_changed_parameters_are_refused(spec):
    with pytest.raises(BlurRefused):
        check_spec(spec)


def test_the_head_area_is_the_padded_top_of_the_box_inside_the_frame():
    p = check_spec(SPEC)
    x, y, w, h = head_region(PERSON, p, W, H)
    # Head = top 32 % of 90 px = 28.8 px; padded by 25 % of the box width (10 px) and the head (7.2 px):
    # 30 .. 90 across, 12.8 .. 56.0 down (outward to whole pixels).
    assert (x, y) == (30, 12)
    assert (x + w, y + h) == (90, 56)
    # Clipped to the frame at its edges; a box with no area has no head.
    assert head_region((-20.0, -10.0, 10.0, 40.0), p, W, H)[:2] == (0, 0)
    assert head_region((10.0, 10.0, 10.0, 50.0), p, W, H) is None


def test_the_mosaic_changes_only_its_region_and_leaves_at_most_four_blocks_across():
    img = np.random.default_rng(1).integers(0, 256, (H, W, 3), dtype=np.uint8)
    before = img.copy()
    region = (30, 12, 60, 45)
    mosaic(img, region, 12)
    x, y, w, h = region
    outside = np.ones((H, W), dtype=bool)
    outside[y : y + h, x : x + w] = False
    assert (img[outside] == before[outside]).all()
    inside = img[y : y + h, x : x + w].reshape(-1, 3)
    assert len({tuple(c) for c in inside}) <= 16, "4 x 4 blocks at most"
    assert not (img[y : y + h, x : x + w] == before[y : y + h, x : x + w]).all()


def test_every_person_head_is_blurred_between_looks_and_nothing_else():
    p = check_spec(SPEC)
    fs = frames(12)  # 0 .. 440 ms at 25 fps: looks at 0, 200 and 400 ms
    looks: list[int] = []

    def detect(f):
        looks.append(f.t_ms)
        return [
            Detection("player", 0.9, PERSON),
            Detection("ball", 0.99, (120.0, 100.0, 126.0, 106.0)),  # not a person
            Detection("referee", 0.1, (0.0, 0.0, 30.0, 60.0)),  # under the score floor
        ]

    out: list[np.ndarray] = []
    rep = run_face_blur(fs, detect, out.append, p)
    assert looks == [0, 200, 400]
    assert rep.frames == 12 and rep.regions_blurred == 3 and rep.duration_ms == 440
    x, y, w, h = head_region(PERSON, p, W, H)
    for f, o in zip(fs, out):
        assert not (o[y : y + h, x : x + w] == f.pixels[y : y + h, x : x + w]).all(), f.t_ms
        rest = np.ones((H, W), dtype=bool)
        rest[y : y + h, x : x + w] = False
        assert (o[rest] == f.pixels[rest]).all(), "only the head area changes"
        assert o is not f.pixels, "the decoded frame itself is never edited"


def test_a_head_stays_blurred_for_its_hold_after_the_person_is_lost():
    p = check_spec(SPEC)
    fs = frames(20)  # 0 .. 760 ms
    seen = {"n": 0}

    def detect(f):
        seen["n"] += 1
        return [Detection("player", 0.9, PERSON)] if f.t_ms == 0 else []

    out: list[np.ndarray] = []
    run_face_blur(fs, detect, out.append, p)
    x, y, w, h = head_region(PERSON, p, W, H)
    blurred = [not (o[y : y + h, x : x + w] == f.pixels[y : y + h, x : x + w]).all() for f, o in zip(fs, out)]
    # Held until 400 ms after the look at 0 ms, then gone.
    assert blurred == [f.t_ms <= 400 for f in fs]


def test_a_detector_failure_stops_before_any_unblurred_frame_is_written():
    p = check_spec(SPEC)
    out: list[np.ndarray] = []

    def broken(f):
        raise RuntimeError("detector down")

    with pytest.raises(RuntimeError):
        run_face_blur(frames(3), broken, out.append, p)
    assert out == []
    with pytest.raises(ValueError):
        run_face_blur([Frame(0, 0, W, H, None)], lambda f: [], out.append, p)


def test_the_result_is_counts_and_hashes_only(tmp_path):
    p = check_spec(SPEC)
    copy_path = tmp_path / "blurred.mp4"
    copy_path.write_bytes(b"synthetic-copy")
    rep = run_face_blur(frames(2), lambda f: [Detection("player", 0.9, PERSON)], lambda px: None, p)
    result = blur_result(p, rep, str(copy_path))
    assert result == {
        "schemaVersion": 1,
        "blur": {
            "version": "face-blur-1",
            "paramsSha256": FACE_BLUR_1_SHA256,
            "sizeBytes": len(b"synthetic-copy"),
            "sha256": hashlib.sha256(b"synthetic-copy").hexdigest(),
            "durationMs": 40,
            "regionsBlurred": 1,
        },
    }
