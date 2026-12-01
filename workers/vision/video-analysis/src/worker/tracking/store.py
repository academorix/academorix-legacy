"""The tracking file: one Parquet file per match (ADR 0080 decision 1).

One row per track per analysed frame::

    track_id   string   t1, t2 … (the result's track ids) or "ball"
    frame      int32    the analysed frame index (0-based, at the run's analysis rate)
    t_ms       int32    the frame's time in the video
    x_m, y_m   float64  the position on the pitch in metres (the very numbers the run measured with)
    team_side  string   home | away | unknown
    role       string   player | goalkeeper | referee | ball

and one key-value entry, ``academorix.tracking``: the schema version, the analysis rate, the frame
count, the video's length (milliseconds) and the pitch size. Rows are sorted by track and frame and compressed
with ZSTD (about 20 to 60 MB for a full match at 10 to 25 Hz).

Nothing else, ever: no athlete id, name, shirt number, frame, crop, face or embedding. A file with any
other column, or without the entry, is refused when it is read (``check_schema``).
"""

from __future__ import annotations

import hashlib
import json
import os
import re
from dataclasses import dataclass
from typing import Iterable, Optional, Sequence

import numpy as np
import pyarrow as pa
import pyarrow.parquet as pq

SCHEMA_VERSION = 1
META_KEY = b"academorix.tracking"
BALL = "ball"
TRACK_ID = re.compile(r"^(t[0-9]{1,6}|ball)$")
SIDES = ("home", "away", "unknown")
ROLES = ("player", "goalkeeper", "referee", "ball")
#: At most this many tracks in one file (the result schema's own cap is lower).
MAX_TRACKS = 400
#: Rows per row group: a few seconds of a whole team, so DuckDB skips what a query does not need.
ROW_GROUP_ROWS = 131_072

COLUMNS = (
    pa.field("track_id", pa.string(), nullable=False),
    pa.field("frame", pa.int32(), nullable=False),
    pa.field("t_ms", pa.int32(), nullable=False),
    pa.field("x_m", pa.float64(), nullable=False),
    pa.field("y_m", pa.float64(), nullable=False),
    pa.field("team_side", pa.string(), nullable=False),
    pa.field("role", pa.string(), nullable=False),
)
COLUMN_NAMES = tuple(f.name for f in COLUMNS)


class TrackingFileError(ValueError):
    """The file is not a tracking file this worker may read (wrong columns, no metadata)."""


@dataclass(frozen=True)
class TrackingMeta:
    fps: float
    total_frames: int
    duration_ms: int
    pitch_length_m: float
    pitch_width_m: float

    def to_json(self) -> bytes:
        return json.dumps(
            {
                "schemaVersion": SCHEMA_VERSION,
                "fps": self.fps,
                "totalFrames": self.total_frames,
                "durationMs": self.duration_ms,
                "pitch": {"lengthM": self.pitch_length_m, "widthM": self.pitch_width_m},
            },
            separators=(",", ":"),
            sort_keys=True,
        ).encode("utf-8")

    @staticmethod
    def from_json(raw: bytes) -> "TrackingMeta":
        try:
            d = json.loads(raw.decode("utf-8"))
            if d.get("schemaVersion") != SCHEMA_VERSION:
                raise TrackingFileError("unknown tracking schema version")
            meta = TrackingMeta(
                fps=float(d["fps"]),
                total_frames=int(d["totalFrames"]),
                duration_ms=int(d["durationMs"]),
                pitch_length_m=float(d["pitch"]["lengthM"]),
                pitch_width_m=float(d["pitch"]["widthM"]),
            )
        except TrackingFileError:
            raise
        except (KeyError, TypeError, ValueError, UnicodeDecodeError):
            raise TrackingFileError("the tracking metadata is malformed") from None
        if not (0 < meta.fps <= 60 and meta.total_frames >= 0 and 0 <= meta.duration_ms <= 4 * 3600 * 1000):
            raise TrackingFileError("the tracking metadata is out of range")
        return meta


@dataclass(frozen=True)
class TrackRows:
    """One track's positions: what the run measured, in frame order."""

    track_id: str
    team_side: str
    role: str
    frames: np.ndarray
    xy: np.ndarray


@dataclass(frozen=True)
class FileFacts:
    """What a written file holds: its rows, its track ids (sorted), its size and SHA-256."""

    rows: int
    track_ids: tuple[str, ...]
    bytes: int
    sha256: str

    def to_wire(self) -> dict:
        return {
            "rows": self.rows,
            "trackIds": list(self.track_ids),
            "bytes": self.bytes,
            "sha256": self.sha256,
        }


def schema(meta: TrackingMeta) -> pa.Schema:
    return pa.schema(list(COLUMNS), metadata={META_KEY: meta.to_json()})


def _check_track(t: TrackRows) -> None:
    if not TRACK_ID.match(t.track_id):
        raise TrackingFileError("a track id outside the result's ids")
    if t.team_side not in SIDES or t.role not in ROLES:
        raise TrackingFileError("a team side or role outside the closed lists")
    if (t.track_id == BALL) != (t.role == "ball"):
        raise TrackingFileError("only the ball has the ball's id and role")
    if len(t.frames) != len(t.xy):
        raise TrackingFileError("frames and positions differ in length")


def tracking_table(tracks: Sequence[TrackRows], meta: TrackingMeta) -> pa.Table:
    """The table of every track's positions, sorted by track id (as text) and frame."""
    if len(tracks) > MAX_TRACKS:
        raise TrackingFileError("too many tracks for one file")
    seen: set[str] = set()
    cols: dict[str, list] = {n: [] for n in COLUMN_NAMES}
    for t in sorted(tracks, key=lambda x: x.track_id):
        _check_track(t)
        if t.track_id in seen:
            raise TrackingFileError("a track appears twice")
        seen.add(t.track_id)
        order = np.argsort(np.asarray(t.frames, dtype=np.int64), kind="stable")
        frames = np.asarray(t.frames, dtype=np.int64)[order]
        xy = np.asarray(t.xy, dtype=np.float64).reshape(-1, 2)[order]
        n = len(frames)
        cols["track_id"].extend([t.track_id] * n)
        cols["frame"].extend(int(f) for f in frames)
        cols["t_ms"].extend(int(round(int(f) * 1000 / meta.fps)) for f in frames)
        cols["x_m"].extend(float(v) for v in xy[:, 0])
        cols["y_m"].extend(float(v) for v in xy[:, 1])
        cols["team_side"].extend([t.team_side] * n)
        cols["role"].extend([t.role] * n)
    return pa.Table.from_pydict(cols, schema=schema(meta))


def from_run(
    numbered: Iterable[tuple],
    ball_frames: np.ndarray,
    ball_xy: np.ndarray,
    meta: TrackingMeta,
) -> pa.Table:
    """The run's tracks (``(track id, track, frames, xy)`` as ``main._paths`` numbers them) and the ball."""
    tracks = [TrackRows(tid, t.team_side, t.role, np.asarray(f), np.asarray(xy)) for tid, t, f, xy in numbered]
    if len(ball_frames):
        tracks.append(TrackRows(BALL, "unknown", "ball", np.asarray(ball_frames), np.asarray(ball_xy)))
    return tracking_table(tracks, meta)


def sha256_file(path: str) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def write_tracking(table: pa.Table, path: str) -> FileFacts:
    """Write the table as the tracking file (ZSTD, row groups of ``ROW_GROUP_ROWS``)."""
    check_schema(table.schema)
    pq.write_table(
        table,
        path,
        compression="zstd",
        row_group_size=ROW_GROUP_ROWS,
        use_dictionary=["track_id", "team_side", "role"],
        write_statistics=True,
    )
    ids = tuple(sorted(set(table.column("track_id").to_pylist())))
    return FileFacts(table.num_rows, ids, os.path.getsize(path), sha256_file(path))


def check_schema(s: pa.Schema) -> TrackingMeta:
    """The file's metadata, after checking it has exactly the tracking columns (refused otherwise)."""
    names = tuple(s.names)
    if names != COLUMN_NAMES:
        raise TrackingFileError("the file's columns are not the tracking columns")
    for want in COLUMNS:
        got = s.field(want.name)
        if not got.type.equals(want.type) and not (
            pa.types.is_string(want.type) and pa.types.is_dictionary(got.type)
        ):
            raise TrackingFileError(f"column {want.name} has the wrong type")
    raw = (s.metadata or {}).get(META_KEY)
    if not raw:
        raise TrackingFileError("the file has no tracking metadata")
    return TrackingMeta.from_json(raw)


def read_meta(path: str) -> TrackingMeta:
    """The checked metadata of a tracking file on disk."""
    try:
        return check_schema(pq.read_schema(path))
    except (OSError, pa.ArrowInvalid):
        raise TrackingFileError("not a Parquet file") from None


def _clean_ids(ids: Iterable[str]) -> list[str]:
    out = sorted(set(ids))
    if any(not TRACK_ID.match(i) for i in out):
        raise TrackingFileError("a track id outside the result's ids")
    return out


def file_facts(path: str) -> FileFacts:
    """Rows and track ids of a tracking file, read with DuckDB."""
    import duckdb

    read_meta(path)
    con = duckdb.connect(database=":memory:")
    try:
        rows = con.execute("SELECT count(*) FROM read_parquet(?)", [path]).fetchone()
        ids = con.execute(
            "SELECT DISTINCT track_id FROM read_parquet(?) ORDER BY track_id", [path]
        ).fetchall()
    finally:
        con.close()
    return FileFacts(
        int(rows[0]) if rows else 0,
        tuple(str(r[0]) for r in ids),
        os.path.getsize(path),
        sha256_file(path),
    )


def rewrite_without(src: str, dst: str, drop: Iterable[str]) -> FileFacts:
    """Write ``dst`` as ``src`` without every row of the ``drop`` tracks (DuckDB reads, the same
    schema and metadata are written back). The new file is checked to hold none of them; ``src`` is
    left for the caller to discard."""
    import duckdb

    meta = read_meta(src)
    dropped = _clean_ids(drop)
    con = duckdb.connect(database=":memory:")
    try:
        con.register("drop_ids", pa.table({"track_id": pa.array(dropped, type=pa.string())}))
        kept = con.execute(
            "SELECT track_id, frame, t_ms, x_m, y_m, team_side, role FROM read_parquet(?) "
            "WHERE track_id NOT IN (SELECT track_id FROM drop_ids) ORDER BY track_id, frame",
            [src],
        ).fetch_arrow_table()
    finally:
        con.close()
    table = pa.Table.from_arrays(
        [kept.column(n).cast(f.type) for n, f in zip(COLUMN_NAMES, COLUMNS)],
        schema=schema(meta),
    )
    facts = write_tracking(table, dst)
    left = set(facts.track_ids) & set(dropped)
    if left:
        raise TrackingFileError("the rewritten file still holds a dropped track")
    return facts


def drop_list(ids: Optional[Iterable[str]]) -> list[str]:
    """A checked, sorted list of track ids to leave out."""
    return _clean_ids(ids or [])
