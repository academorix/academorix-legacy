"""The tracking file (ADR 0080 decision 1): what the match job writes, what a rewrite leaves out.

Checks: the fake pipeline writes one row per track per analysed frame with exactly the tracking
columns and metadata (no athlete id, name, frame, crop or embedding column); a spec without
``trackingStore`` writes nothing; a file with any other column, or without the metadata, is refused;
a rewrite without some tracks holds none of their rows, keeps everyone else's rows and the metadata
unchanged, and refuses ids that are not track ids.
"""

from __future__ import annotations

import json
from pathlib import Path

import duckdb
import numpy as np
import pyarrow as pa
import pyarrow.parquet as pq
import pytest

from worker.main import run_job
from worker.tracking.store import (
    COLUMN_NAMES,
    META_KEY,
    TrackingFileError,
    TrackingMeta,
    TrackRows,
    check_schema,
    file_facts,
    read_meta,
    rewrite_without,
    tracking_table,
    write_tracking,
)

HERE = Path(__file__).parent
SPEC = json.loads((HERE / "job-spec-v1.json").read_text(encoding="utf-8"))
FORBIDDEN = ("athlete", "name", "face", "crop", "image", "frame_jpeg", "embedding", "shirt")


@pytest.fixture(scope="module")
def written(tmp_path_factory):
    path = str(tmp_path_factory.mktemp("store") / "tracking.parquet")
    result = run_job({**SPEC, "trackingStore": True}, tracking_sink=path)
    return path, result


def _count(path: str, where: str = "true") -> int:
    return duckdb.sql(f"SELECT count(*) FROM read_parquet('{path}') WHERE {where}").fetchone()[0]


def test_the_match_job_writes_every_track_and_the_ball(written):
    path, result = written
    meta = read_meta(path)
    assert meta.fps == SPEC["analysisFps"]
    assert meta.duration_ms == SPEC["durationS"] * 1000
    assert (meta.pitch_length_m, meta.pitch_width_m) == (60.0, 40.0)
    ids = set(file_facts(path).track_ids)
    assert ids == {t["trackId"] for t in result["tracks"]} | {"ball"}
    # One row per frame a track was seen in: the result's own frame counts.
    for t in result["tracks"]:
        assert _count(path, f"track_id = '{t['trackId']}'") == t["framesSeen"]
    # Rows sorted by track and frame, times from the analysis rate.
    rows = duckdb.sql(f"SELECT frame, t_ms FROM read_parquet('{path}') WHERE track_id = 't1' ORDER BY frame").fetchall()
    assert all(t == round(f * 1000 / SPEC["analysisFps"]) for f, t in rows)


def test_the_file_holds_the_tracking_columns_only(written):
    path, _ = written
    s = pq.read_schema(path)
    assert tuple(s.names) == COLUMN_NAMES
    assert not any(any(bad in n for bad in FORBIDDEN) for n in s.names)
    assert set(json.loads(s.metadata[META_KEY])) == {"schemaVersion", "fps", "totalFrames", "durationMs", "pitch"}
    roles = {r[0] for r in duckdb.sql(f"SELECT DISTINCT role FROM read_parquet('{path}')").fetchall()}
    assert roles <= {"player", "goalkeeper", "referee", "ball"}


def test_no_tracking_file_unless_the_spec_asks(tmp_path):
    path = tmp_path / "tracking.parquet"
    run_job(SPEC, tracking_sink=str(path))
    assert not path.exists()
    # Asked, but no path given (a local run): nothing written either, the result is the same.
    assert run_job({**SPEC, "trackingStore": True}) == run_job(SPEC)


def _meta() -> TrackingMeta:
    return TrackingMeta(fps=5.0, total_frames=10, duration_ms=2000, pitch_length_m=60.0, pitch_width_m=40.0)


def test_a_file_with_another_column_or_no_metadata_is_refused(tmp_path):
    table = tracking_table(
        [TrackRows("t1", "home", "player", np.arange(3), np.zeros((3, 2)))],
        _meta(),
    )
    extra = table.append_column("athlete_id", pa.array(["ath_x"] * 3))
    with pytest.raises(TrackingFileError):
        check_schema(extra.schema)
    bare = table.replace_schema_metadata({})
    with pytest.raises(TrackingFileError):
        check_schema(bare.schema)
    p = tmp_path / "bad.parquet"
    pq.write_table(extra, p)
    with pytest.raises(TrackingFileError):
        read_meta(str(p))
    (tmp_path / "junk.parquet").write_bytes(b"not parquet")
    with pytest.raises(TrackingFileError):
        read_meta(str(tmp_path / "junk.parquet"))


def test_track_ids_sides_and_roles_are_closed_lists():
    with pytest.raises(TrackingFileError):
        tracking_table([TrackRows("ath_1", "home", "player", np.arange(2), np.zeros((2, 2)))], _meta())
    with pytest.raises(TrackingFileError):
        tracking_table([TrackRows("t1", "ours", "player", np.arange(2), np.zeros((2, 2)))], _meta())
    with pytest.raises(TrackingFileError):
        tracking_table([TrackRows("t1", "home", "ball", np.arange(2), np.zeros((2, 2)))], _meta())


def test_a_rewrite_leaves_out_every_row_of_the_dropped_tracks(written, tmp_path):
    path, result = written
    before = file_facts(path)
    drop = ["t2", "t9"]
    out = str(tmp_path / "rewritten.parquet")
    facts = rewrite_without(path, out, drop)
    assert not set(drop) & set(facts.track_ids)
    assert _count(out, "track_id IN ('t2', 't9')") == 0
    dropped_rows = sum(t["framesSeen"] for t in result["tracks"] if t["trackId"] in drop)
    assert facts.rows == before.rows - dropped_rows
    # Everyone else's rows are exactly the same.
    keep_sql = "SELECT * FROM read_parquet('{}') WHERE track_id NOT IN ('t2','t9') ORDER BY track_id, frame"
    assert duckdb.sql(keep_sql.format(path)).fetchall() == duckdb.sql(keep_sql.format(out)).fetchall()
    assert read_meta(out) == read_meta(path)
    assert facts.sha256 != before.sha256


def test_a_rewrite_refuses_ids_that_are_not_tracks(written, tmp_path):
    path, _ = written
    with pytest.raises(TrackingFileError):
        rewrite_without(path, str(tmp_path / "x.parquet"), ["ath_123"])


def test_write_checks_the_schema(tmp_path):
    table = tracking_table([TrackRows("t1", "home", "player", np.arange(3), np.ones((3, 2)))], _meta())
    facts = write_tracking(table, str(tmp_path / "ok.parquet"))
    assert facts.rows == 3 and facts.track_ids == ("t1",)
    with pytest.raises(TrackingFileError):
        write_tracking(table.append_column("note", pa.array(["x"] * 3)), str(tmp_path / "no.parquet"))
