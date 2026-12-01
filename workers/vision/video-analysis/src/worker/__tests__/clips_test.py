"""Highlight clip step (video.highlights): fail-closed blurring, the strict contract, ffmpeg end to end.

The end-to-end test cuts synthetic ffmpeg test video (no person, no academy footage) and checks the
pixels: inside an unconfirmed player's box the picture is blurred, inside the kept player's box it
is not. It is skipped when ffmpeg is missing.
"""

from __future__ import annotations

import json
import shutil
import subprocess
from pathlib import Path

import numpy as np
import pytest
from pydantic import ValidationError

from worker.clips import (
    ENCODERS,
    FORBIDDEN_ENCODERS,
    ClipSpec,
    HighlightJobSpecV1,
    HighlightResultV1,
    PersonBox,
    TrackBoxes,
    blur_plan,
    check_result,
    filter_graph,
    run_highlights,
)

W, H = 320, 240
STEP = 200  # ms between sampled moments (5 fps)
KEEP_BOX = (20.0, 60.0, 80.0, 180.0)  # t2: confirmed, consented → stays visible
OTHER_BOX = (200.0, 60.0, 260.0, 180.0)  # t5: never confirmed → blurred
STRANGER_BOX = (120.0, 20.0, 150.0, 70.0)  # matched to no track → blurred


def spec(keep=("t2", "t4"), clips=None) -> dict:
    return {
        "schemaVersion": 1,
        "jobId": "vhr_job",
        "objectKey": "tenant/video/file",
        "blur": {"mode": "box", "padRatio": 0.15, "wholePictureWithoutBoxes": True},
        "reels": [
            {
                "reelId": "vhr_1",
                "featuredTrackId": "t2",
                "keepTrackIds": list(keep),
                "clips": clips
                or [
                    {"clipId": "vhc_1", "kind": "shot", "startMs": 0, "endMs": 1600},
                    {"clipId": "vhc_2", "kind": "touch", "startMs": 2000, "endMs": 3600},
                ],
            }
        ],
    }


def boxes(until_ms: int = 4000, gap: tuple[int, int] | None = None) -> TrackBoxes:
    tb = TrackBoxes(W, H, STEP)
    for t in range(0, until_ms + 1, STEP):
        if gap and gap[0] <= t < gap[1]:
            continue
        tb.moments[t] = [
            PersonBox("t2", KEEP_BOX),
            PersonBox("t5", OTHER_BOX),
            PersonBox(None, STRANGER_BOX),
        ]
    return tb


def clip(start=0, end=1600) -> ClipSpec:
    return ClipSpec.model_validate({"clipId": "vhc_1", "kind": "shot", "startMs": start, "endMs": end})


def test_everyone_not_kept_is_blurred_the_kept_player_is_not():
    plan = blur_plan(clip(), {"t2", "t4"}, boxes(), 0.15)
    assert plan.unblurred_track_ids == {"t2"}
    assert plan.blurred_track_ids == {"t5"}  # the unconfirmed track
    assert plan.untracked > 0  # people matched to no track: blurred too
    assert plan.whole == []
    # No region covers the kept player's box; one covers the unconfirmed player's.
    for r in plan.regions:
        assert not (r.x <= KEEP_BOX[0] and r.x + r.w >= KEEP_BOX[2] and r.y <= KEEP_BOX[1])
    assert any(r.x <= OTHER_BOX[0] and r.x + r.w >= OTHER_BOX[2] for r in plan.regions)


def test_moments_without_boxes_blur_the_whole_picture():
    plan = blur_plan(clip(), {"t2"}, boxes(gap=(600, 1200)), 0.15)
    assert plan.whole, "a gap in the box data must blur the whole picture"
    assert all(0 <= t0 < t1 <= 1.6 for t0, t1 in plan.whole)


def test_filter_graph_blurs_each_region_in_its_window():
    plan = blur_plan(clip(), {"t2"}, boxes(), 0.15)
    g = filter_graph(plan, W, H)
    assert g.count("boxblur") == len(plan.regions)
    assert g.count("enable='between(t,") == len(plan.regions)
    assert g.endswith("[vout]")
    assert filter_graph(blur_plan(clip(), {"t2", "t5"}, TrackBoxes(W, H, STEP, {0: []}), 0.1), W, H).count("boxblur") > 0


def test_spec_carries_no_athlete_and_keeps_the_featured_track():
    HighlightJobSpecV1.model_validate(spec())
    bad = spec()
    bad["reels"][0]["athleteId"] = "ath_x"
    with pytest.raises(ValidationError):
        HighlightJobSpecV1.model_validate(bad)
    with pytest.raises(ValidationError):
        HighlightJobSpecV1.model_validate(spec(keep=("t4",)))


def _result(unblurred=("t2",), blurred=("t5",), extra=None) -> dict:
    c = {
        "clipId": "vhc_1",
        "durationMs": 1600,
        "sizeBytes": 10,
        "blurredTrackIds": list(blurred),
        "unblurredTrackIds": list(unblurred),
        "untrackedBlurred": 1,
        "wholePictureBlurs": 0,
        **(extra or {}),
    }
    return {
        "schemaVersion": 1,
        "runner": "batch",
        "gpuSeconds": 4,
        "reels": [{"reelId": "vhr_1", "durationMs": 1600, "sizeBytes": 10, "clips": [c]}],
    }


def test_result_check_refuses_an_unconfirmed_player_left_visible():
    s = HighlightJobSpecV1.model_validate(spec(clips=[{"clipId": "vhc_1", "kind": "shot", "startMs": 0, "endMs": 1600}]))
    check_result(s, HighlightResultV1.model_validate(_result()))
    with pytest.raises(ValueError, match="t5 was left visible"):
        check_result(s, HighlightResultV1.model_validate(_result(unblurred=("t2", "t5"), blurred=())))
    with pytest.raises(ValueError, match="featured player was blurred"):
        check_result(s, HighlightResultV1.model_validate(_result(unblurred=(), blurred=("t2",))))
    with pytest.raises(ValidationError):
        HighlightResultV1.model_validate(_result(extra={"faceCrop": "x"}))


def test_no_gpl_encoder_is_ever_used():
    assert not set(ENCODERS) & set(FORBIDDEN_ENCODERS)


def test_matches_the_typescript_contract_field_names():
    ts = (Path(__file__).parents[6] / "packages/academorix/domain/src/core/video/highlights.ts").read_text(encoding="utf-8")
    for name in ("keepTrackIds", "featuredTrackId", "wholePictureWithoutBoxes", "unblurredTrackIds", "untrackedBlurred", "wholePictureBlurs"):
        assert name in ts


# --- ffmpeg end to end ---------------------------------------------------------------------------

needs_ffmpeg = pytest.mark.skipif(
    shutil.which("ffmpeg") is None or shutil.which("ffprobe") is None, reason="ffmpeg not installed"
)


def _frame(path: Path, t: float) -> np.ndarray:
    raw = subprocess.run(
        ["ffmpeg", "-v", "error", "-ss", f"{t:.2f}", "-i", str(path), "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "gray", "-"],
        check=True,
        capture_output=True,
    ).stdout
    return np.frombuffer(raw[: W * H], dtype=np.uint8).reshape(H, W).astype(float)


def _detail(img: np.ndarray, box) -> float:
    x1, y1, x2, y2 = (int(v) for v in box)
    patch = img[y1:y2, x1:x2]
    return float(np.abs(np.diff(patch, axis=1)).mean() + np.abs(np.diff(patch, axis=0)).mean())


@needs_ffmpeg
def test_cuts_blurred_clips_and_a_reel(tmp_path: Path):
    video = tmp_path / "synthetic.mp4"
    subprocess.run(
        ["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", f"testsrc2=size={W}x{H}:rate=10:duration=4",
         "-c:v", "mpeg4", "-q:v", "2", str(video)],
        check=True,
    )  # fmt: skip
    run = run_highlights(spec(), video, boxes(), tmp_path / "out")
    r = run.result["reels"][0]
    assert {c["clipId"] for c in r["clips"]} == {"vhc_1", "vhc_2"}
    for c in r["clips"]:
        assert c["unblurredTrackIds"] == ["t2"]
        assert c["blurredTrackIds"] == ["t5"]
        assert 1400 <= c["durationMs"] <= 1800
    assert 2800 <= r["durationMs"] <= 3600
    assert run.files["vhr_1"].stat().st_size > 0
    json.dumps(run.result)  # wire-ready

    # Pixels: the unconfirmed player's box lost its detail; the kept player's box did not.
    original = _frame(video, 0.8)
    cut = _frame(run.files["vhc_1"], 0.8)
    assert _detail(cut, OTHER_BOX) < 0.5 * _detail(original, OTHER_BOX)
    assert _detail(cut, KEEP_BOX) > 0.7 * _detail(original, KEEP_BOX)
    # No audio track in any output.
    streams = subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries", "stream=codec_type", "-of", "csv=p=0", str(run.files["vhr_1"])],
        check=True,
        capture_output=True,
        text=True,
    ).stdout.split()
    assert streams == ["video"]
