"""The fake pipeline end to end: deterministic, schema-valid, no face data, fake-only."""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np
import pytest

from worker.main import JobSpec, cli, run_job
from worker.schema import VideoResultV1, validate_result
from worker.stages.frames import NotConfigured
from worker.stages.pitch import apply_homography, homography_from_points

HERE = Path(__file__).parent
SPEC = json.loads((HERE / "fixtures" / "job-spec-v1.json").read_text(encoding="utf-8"))
FIXTURE = (
    HERE.parents[5] / "packages" / "academorix" / "domain" / "src" / "core" / "video" / "fixtures" / "result-v1.json"
)

# Words that must never appear as a field anywhere in a result (no biometric or identity data).
FORBIDDEN_FIELD_WORDS = ("face", "embedding", "crop", "image", "frame_pixels", "athlete", "name", "photo")


def _keys(obj, out=None):
    out = set() if out is None else out
    if isinstance(obj, dict):
        for k, v in obj.items():
            out.add(k)
            _keys(v, out)
    elif isinstance(obj, list):
        for v in obj:
            _keys(v, out)
    return out


def test_deterministic():
    assert run_job(SPEC) == run_job(SPEC)


def test_schema_valid_and_fake_runner():
    result = run_job(SPEC)
    parsed = validate_result(result)
    assert parsed.runner == "fake"
    assert parsed.duration_s == 600
    assert parsed.gpu_seconds == 900  # 1.5 GPU-minutes per match minute (planning figure)


def test_no_face_or_identity_fields():
    keys = {k.lower() for k in _keys(run_job(SPEC))}
    for word in FORBIDDEN_FIELD_WORDS:
        assert not any(word in k for k in keys), f"result carries a {word!r} field"


def test_tracks_are_clean_and_numbered_by_shirt():
    r = run_job(SPEC)
    players = [t for t in r["tracks"] if t["role"] != "referee"]
    assert len(players) == 12
    home = sorted(t["shirtNumber"] for t in players if t["teamSide"] == "home")
    away = sorted(t["shirtNumber"] for t in players if t["teamSide"] == "away")
    assert home == [1, 4, 6, 8, 10, 14]
    assert away == [1, 3, 5, 7, 9, 11]
    low = sorted(t["shirtNumber"] for t in players if t["shirtNumberConfidence"] < 0.7)
    assert low == [6, 14]


def test_occlusion_lowers_confidence_below_the_family_threshold():
    r = run_job(SPEC)
    six = next(t for t in r["tracks"] if t["teamSide"] == "home" and t["shirtNumber"] == 6)
    assert six["framesSeen"] < 3000
    assert all(m["confidence"] < 0.7 for m in r["metrics"] if m["trackId"] == six["trackId"])


def test_events_found_by_rules():
    r = run_job(SPEC)
    kinds = {e["kind"] for e in r["events"]}
    assert {"sprint", "pass", "possession", "shot"} <= kinds
    sprinters = {e["trackId"] for e in r["events"] if e["kind"] == "sprint"}
    keepers = {t["trackId"] for t in r["tracks"] if t["role"] == "goalkeeper"}
    assert sprinters and not (sprinters & keepers)


def test_matches_the_shared_fixture():
    """The backend's fake runner returns this fixture; it is this pipeline's output."""
    fixture = json.loads(FIXTURE.read_text(encoding="utf-8"))
    result = run_job(SPEC)
    assert result["tracks"] == fixture["tracks"]
    assert [(e["kind"], e["tMs"], e["trackId"]) for e in result["events"]] == [
        (e["kind"], e["tMs"], e["trackId"]) for e in fixture["events"]
    ]
    for got, want in zip(result["metrics"], fixture["metrics"]):
        assert (got["trackId"], got["metric"]) == (want["trackId"], want["metric"])
        assert got["value"] == pytest.approx(want["value"], abs=0.11)
        assert got["confidence"] == pytest.approx(want["confidence"], abs=0.011)


def test_real_detectors_refuse_without_a_staged_video():
    # rf-detr runs only over a staged local file (videoPath); rt-detr / yolox are not built.
    for detector in ("rf-detr", "rt-detr", "yolox"):
        with pytest.raises(NotConfigured):
            run_job({**SPEC, "detector": detector})


def test_job_spec_refuses_unknown_fields():
    with pytest.raises(Exception):
        JobSpec.model_validate({**SPEC, "athleteIds": ["ath_x"]})
    with pytest.raises(Exception):
        JobSpec.model_validate({**SPEC, "detector": "ultralytics"})


def test_cli_writes_result(tmp_path):
    job = tmp_path / "job.json"
    out = tmp_path / "result.json"
    job.write_text(json.dumps(SPEC), encoding="utf-8")
    assert cli(["--job", str(job), "--out", str(out)]) == 0
    VideoResultV1.model_validate(json.loads(out.read_text(encoding="utf-8")))
    job.write_text(json.dumps({**SPEC, "detector": "rf-detr"}), encoding="utf-8")
    assert cli(["--job", str(job), "--out", str(out)]) == 3


def test_homography_round_trip():
    src = np.array([[0, 0], [1920, 0], [1920, 1080], [0, 1080]], dtype=float)
    dst = np.array([[0, 0], [60, 0], [60, 40], [0, 40]], dtype=float)
    h = homography_from_points(src, dst)
    pts = apply_homography(h, np.array([[960.0, 540.0], [1920.0, 1080.0]]))
    assert pts == pytest.approx(np.array([[30.0, 20.0], [60.0, 40.0]]), abs=1e-6)
