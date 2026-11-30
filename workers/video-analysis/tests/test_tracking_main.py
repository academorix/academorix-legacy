"""The tracking job's CLI and its strict spec and result (ADR 0080).

Checks: a rewrite through the CLI writes the new file and a result naming what it dropped; a spec
naming an athlete or any field outside the spec is refused (exit 3) and a file that is not a
tracking file is refused (exit 4), with nothing written; the result refuses extra fields (an athlete
id, an embedding), a rewrite that still holds a dropped track, and numbers on a recompute's drop list.
"""

from __future__ import annotations

import json
from pathlib import Path

import pytest
from pydantic import ValidationError

from worker.main import run_job
from worker.tracking.schema import TrackingSpec, validate_tracking_result
from worker.tracking.store import file_facts
from worker.tracking_main import FILE_REFUSED, SPEC_REFUSED, cli, run_tracking

HERE = Path(__file__).parent
SPEC = json.loads((HERE / "job-spec-v1.json").read_text(encoding="utf-8"))


@pytest.fixture(scope="module")
def tracking_file(tmp_path_factory):
    path = tmp_path_factory.mktemp("cli") / "tracking.parquet"
    run_job({**SPEC, "trackingStore": True}, tracking_sink=str(path))
    return path


def test_a_rewrite_through_the_cli(tracking_file, tmp_path):
    job = tmp_path / "job.json"
    job.write_text(json.dumps({"jobId": "vjb_1", "op": "rewrite", "dropTracks": ["t3", "t8"]}), encoding="utf-8")
    out, new = tmp_path / "result.json", tmp_path / "new.parquet"
    assert cli(["--job", str(job), "--in", str(tracking_file), "--out", str(out), "--parquet-out", str(new)]) == 0
    result = json.loads(out.read_text(encoding="utf-8"))
    assert result["op"] == "rewrite" and result["droppedTracks"] == ["t3", "t8"]
    facts = file_facts(str(new))
    assert result["file"] == facts.to_wire()
    assert "t3" not in facts.track_ids and "t8" not in facts.track_ids


@pytest.mark.parametrize(
    "spec",
    [
        {"jobId": "j", "op": "recompute", "keepTracks": ["t1"], "athleteIds": ["ath_1"]},
        {"jobId": "j", "op": "recompute", "keepTracks": ["ath_1"]},
        {"jobId": "j", "op": "rewrite"},  # a rewrite names what it drops
        {"jobId": "j", "op": "recompute", "keepTracks": ["t1"], "dropTracks": ["t1"]},
        {"jobId": "j", "op": "recompute", "periods": [{"index": 2, "startMs": 0, "endMs": 10}]},
        {"jobId": "j", "op": "frames"},
    ],
)
def test_a_spec_outside_the_schema_is_refused(spec, tracking_file, tmp_path):
    job = tmp_path / "job.json"
    job.write_text(json.dumps(spec), encoding="utf-8")
    out = tmp_path / "result.json"
    assert cli(["--job", str(job), "--in", str(tracking_file), "--out", str(out)]) == SPEC_REFUSED
    assert not out.exists()


def test_a_file_that_is_not_tracking_data_is_refused(tmp_path):
    job = tmp_path / "job.json"
    job.write_text(json.dumps({"jobId": "j", "op": "recompute", "keepTracks": ["t1"]}), encoding="utf-8")
    bad = tmp_path / "video.mp4"
    bad.write_bytes(b"\x00\x00\x00 ftypisom")
    out = tmp_path / "result.json"
    assert cli(["--job", str(job), "--in", str(bad), "--out", str(out)]) == FILE_REFUSED
    assert not out.exists()


def _recompute(tracking_file) -> dict:
    return run_tracking({"jobId": "j", "op": "recompute", "keepTracks": ["t2", "t3"]}, str(tracking_file))


def test_the_result_refuses_anything_outside_the_schema(tracking_file):
    good = _recompute(tracking_file)
    validate_tracking_result(good)
    for bad in (
        {**good, "athleteId": "ath_1"},
        {**good, "metrics": [{**good["metrics"][0], "embedding": [0.1, 0.2]}]},
        {**good, "metrics": [{**good["metrics"][0], "trackId": "ath_1"}]},
        {**good, "metrics": [{**good["metrics"][0], "metric": "face_score"}]},
        {**good, "droppedTracks": ["t9"]},  # a recompute drops nothing
        {**good, "file": {**good["file"], "trackIds": ["t2", "t1"]}},  # not sorted
    ):
        with pytest.raises(ValidationError):
            validate_tracking_result(bad)


def test_a_rewrite_result_that_still_holds_a_dropped_track_is_refused():
    with pytest.raises(ValidationError):
        validate_tracking_result(
            {
                "schemaVersion": 1,
                "kind": "tracking",
                "op": "rewrite",
                "file": {"rows": 3, "trackIds": ["ball", "t1", "t2"], "bytes": 10, "sha256": "a" * 64},
                "droppedTracks": ["t2"],
            }
        )
    with pytest.raises(ValidationError):
        TrackingSpec.model_validate({"jobId": "j", "op": "rewrite", "dropTracks": ["t1"], "keepTracks": ["t1"]})
