"""Recompute a match's numbers from its tracking file, with DuckDB (ADR 0080 decision 2).

No detector, no GPU, no video: the Doha CPU job reads the Parquet file the match's analysis wrote and
works the numbers out again. DuckDB does the reading (only the columns and tracks asked for, the drop
list left out, rows in order) and the SQL-native figures: the per-5-minute windows and who was on the
pitch with whom. The per-player numbers per period come from the same functions the analysis itself
ran (``stages.matchdata.period_metrics``) over the paths DuckDB rebuilt, so a recompute over an
unchanged file gives exactly the numbers the analysis gave (``tests/test_tracking_recompute.py``).

What the recompute takes from the service: the tracks it may report (our side's tracks, ``keepTracks``),
the tracks it must not read (``dropTracks``), the periods and the reviewed events (a coach's
corrections included). Sprints are found again from the positions (they are tracking, not review).
It answers numbers for the kept tracks only.
"""

from __future__ import annotations

from collections import defaultdict
from typing import Sequence

import numpy as np
import pyarrow as pa

from ..stages.events import MAX_STEP_MPS, BallPath, EventOut, PlayerPath, sprint_events
from ..stages.matchdata import PeriodOut, period_at, period_metrics
from . import network
from .schema import SCHEMA_VERSION, TrackingSpec
from .store import BALL, file_facts, read_meta

def _connect():
    import duckdb

    con = duckdb.connect(database=":memory:")
    con.execute("SET threads TO 2")
    return con


def _ids_table(ids: Sequence[str]) -> pa.Table:
    return pa.table({"track_id": pa.array(sorted(set(ids)), type=pa.string())})


def load_paths(con, path: str, total_frames: int) -> tuple[list[PlayerPath], dict[str, str], BallPath]:
    """Every outfield track (players and goalkeepers, both sides) and the ball, minus the drop list
    (``drop_ids``, registered on ``con``), as the analysis held them."""
    rows = con.execute(
        "SELECT track_id, any_value(team_side), any_value(role), "
        "list(frame ORDER BY frame), list(x_m ORDER BY frame), list(y_m ORDER BY frame) "
        "FROM read_parquet(?) WHERE track_id NOT IN (SELECT track_id FROM drop_ids) "
        "GROUP BY track_id ORDER BY track_id",
        [path],
    ).fetchall()
    players: list[PlayerPath] = []
    roles: dict[str, str] = {}
    ball = BallPath(np.zeros(0, dtype=int), np.zeros((0, 2)))
    for tid, side, role, frames, xs, ys in rows:
        f = np.asarray(frames, dtype=int)
        xy = np.column_stack([np.asarray(xs, dtype=float), np.asarray(ys, dtype=float)]) if len(f) else np.zeros((0, 2))
        if tid == BALL:
            ball = BallPath(f, xy)
            continue
        roles[str(tid)] = str(role)
        if role == "referee":
            continue
        players.append(PlayerPath(str(tid), str(side), f, xy, min(1.0, len(f) / max(1, total_frames))))
    return players, roles, ball


def _spec_events(spec: TrackingSpec) -> list[EventOut]:
    """The reviewed events, minus sprints (found again from the positions)."""
    return [
        EventOut(
            e.kind,
            e.t_ms,
            e.track_id,
            0.0,
            0.0,
            1.0,
            receiver=e.receiver_track_id,
            outcome=e.outcome,
        )
        for e in spec.events
        if e.kind != "sprint"
    ]


def _clip(v: float) -> float:
    return float(min(max(v, 0.0), 100_000.0))


def window_rows(
    con,
    path: str,
    fps: float,
    duration_ms: int,
    window_ms: int,
    high_speed_mps: float,
    sprints: Sequence[EventOut],
) -> list[dict]:
    """Distance, high-speed distance and top speed per kept track and 5-minute window (SQL, the same
    step and speed rules as ``stages.metrics``), and the sprints that start in each window."""
    win = max(1, int(round(fps)))
    sql = f"""
      WITH o AS (
        SELECT track_id, frame, x_m, y_m,
          lag(frame) OVER w AS pf, lag(x_m) OVER w AS px, lag(y_m) OVER w AS py,
          lag(frame, {win}) OVER w AS wf, lag(x_m, {win}) OVER w AS wx, lag(y_m, {win}) OVER w AS wy
        FROM read_parquet(?)
        WHERE track_id IN (SELECT track_id FROM keep_ids)
          AND track_id NOT IN (SELECT track_id FROM drop_ids)
        WINDOW w AS (PARTITION BY track_id ORDER BY frame)
      ), s AS (
        SELECT track_id,
          CAST(floor(frame * 1000.0 / ? / ?) AS BIGINT) AS bucket,
          CASE WHEN pf IS NOT NULL AND frame > pf
               THEN sqrt((x_m - px) * (x_m - px) + (y_m - py) * (y_m - py)) END AS step,
          CASE WHEN pf IS NOT NULL AND frame > pf THEN (frame - pf) / ? END AS dt,
          CASE WHEN wf IS NOT NULL AND frame > wf AND (frame - wf) / ? <= 1.5 * {win} / ?
               THEN sqrt((x_m - wx) * (x_m - wx) + (y_m - wy) * (y_m - wy)) / ((frame - wf) / ?) END AS v
        FROM o
      )
      SELECT track_id, bucket,
        sum(CASE WHEN step IS NOT NULL AND step / dt <= ? THEN step ELSE 0 END) AS dist,
        sum(CASE WHEN step IS NOT NULL AND step / dt <= ? AND step / dt >= ? THEN step ELSE 0 END) AS hsd,
        max(CASE WHEN v IS NOT NULL AND v <= ? THEN v ELSE 0 END) AS top,
        count(*) AS seen
      FROM s GROUP BY track_id, bucket ORDER BY track_id, bucket
    """
    rows = con.execute(
        sql,
        [path, fps, window_ms, fps, fps, fps, fps, MAX_STEP_MPS, MAX_STEP_MPS, high_speed_mps, MAX_STEP_MPS],
    ).fetchall()
    starts: dict[tuple[str, int], int] = defaultdict(int)
    for e in sprints:
        if e.track_id is not None:
            starts[(e.track_id, e.t_ms // window_ms)] += 1
    out: list[dict] = []
    for tid, bucket, dist, hsd, top, seen in rows:
        start = int(bucket) * window_ms
        length_ms = max(1, min(window_ms, max(duration_ms, start + 1) - start))
        share = min(1.0, float(seen) / max(1.0, length_ms * fps / 1000.0))
        conf = round(0.92 * share, 2)
        if conf <= 0:
            continue
        values = (
            ("distance_m", round(float(dist), 1), conf),
            ("high_speed_distance_m", round(float(hsd), 1), conf),
            ("top_speed_mps", round(float(top), 2), round(conf * 0.95, 2)),
            ("sprints", float(starts.get((str(tid), int(bucket)), 0)), conf),
        )
        for metric, value, c in values:
            out.append(
                {"trackId": str(tid), "startMs": start, "metric": metric, "value": _clip(value), "confidence": c}
            )
    return out


def presence(con, path: str, fps: float, periods: Sequence[PeriodOut]) -> dict[int, dict[str, set[int]]]:
    """Per period (0 = the whole match), the seconds each kept track was seen in."""
    rows = con.execute(
        "SELECT DISTINCT track_id, CAST(floor(frame / ?) AS BIGINT) AS sec FROM read_parquet(?) "
        "WHERE track_id IN (SELECT track_id FROM keep_ids) "
        "AND track_id NOT IN (SELECT track_id FROM drop_ids) ORDER BY track_id, sec",
        [fps, path],
    ).fetchall()
    out: dict[int, dict[str, set[int]]] = {0: defaultdict(set)}
    for p in periods:
        out[p.index] = defaultdict(set)
    for tid, sec in rows:
        out[0][str(tid)].add(int(sec))
        idx = period_at(periods, int(sec) * 1000)
        if idx is not None:
            out[idx][str(tid)].add(int(sec))
    return out


def together_rows(con, path: str, fps: float, periods: Sequence[PeriodOut]) -> list[dict]:
    """Who was on the pitch with whom: the seconds two kept tracks were both seen in (SQL), per period."""
    rows = con.execute(
        """
        WITH b AS (
          SELECT DISTINCT track_id, CAST(floor(frame / ?) AS BIGINT) AS sec FROM read_parquet(?)
          WHERE track_id IN (SELECT track_id FROM keep_ids)
            AND track_id NOT IN (SELECT track_id FROM drop_ids)
        )
        SELECT a.track_id, c.track_id, a.sec FROM b a JOIN b c ON a.sec = c.sec AND a.track_id < c.track_id
        """,
        [fps, path],
    ).fetchall()
    counts: dict[tuple[str, str, int], int] = defaultdict(int)
    for a, b, sec in rows:
        counts[(str(a), str(b), 0)] += 1
        idx = period_at(periods, int(sec) * 1000)
        if idx is not None:
            counts[(str(a), str(b), idx)] += 1
    return [
        {"aTrackId": a, "bTrackId": b, "period": p, "seconds": min(n, 4 * 3600)}
        for (a, b, p), n in sorted(counts.items(), key=lambda kv: (kv[0][2], kv[0][0], kv[0][1]))
    ]


def pass_edges(events: Sequence[EventOut], keep: set[str], periods: Sequence[PeriodOut]) -> list[dict]:
    """Completed passes between two kept tracks, counted per (passer, receiver, period); 0 = the match."""
    counts: dict[tuple[str, str, int], int] = defaultdict(int)
    for e in events:
        if e.kind != "pass" or e.outcome != "complete" or e.track_id is None or e.receiver is None:
            continue
        if e.track_id not in keep or e.receiver not in keep or e.track_id == e.receiver:
            continue
        counts[(e.track_id, e.receiver, 0)] += 1
        idx = period_at(periods, e.t_ms)
        if idx is not None:
            counts[(e.track_id, e.receiver, idx)] += 1
    return [
        {"fromTrackId": a, "toTrackId": b, "period": p, "count": n}
        for (a, b, p), n in sorted(counts.items(), key=lambda kv: (kv[0][2], kv[0][0], kv[0][1]))
    ]


def network_rows(edges: Sequence[dict], present: dict[int, dict[str, set[int]]]) -> tuple[list[dict], list[dict]]:
    """The network numbers per kept track and per team, for each period with anyone on the pitch."""
    nodes_out: list[dict] = []
    team_out: list[dict] = []
    for period in sorted(present):
        nodes = sorted(t for t, secs in present[period].items() if secs)
        if not nodes:
            continue
        es = [network.Edge(e["fromTrackId"], e["toTrackId"], e["count"]) for e in edges if e["period"] == period]
        per = network.node_numbers(nodes, es)
        for tid in nodes:
            for metric in network.NODE_METRICS:
                nodes_out.append({"trackId": tid, "period": period, "metric": metric, "value": _clip(per[tid][metric])})
        team = network.team_numbers(nodes, es)
        for metric in network.TEAM_METRICS:
            team_out.append({"period": period, "metric": metric, "value": _clip(team[metric])})
    return nodes_out, team_out


def recompute(spec: TrackingSpec, path: str) -> dict:
    """The tracking result of a recompute: numbers per period, windows, edges and network numbers."""
    meta = read_meta(path)
    fps = meta.fps
    keep = set(spec.keep_tracks)
    periods = [PeriodOut(p.index, p.start_ms, p.end_ms, "spec", 1.0) for p in spec.periods]
    con = _connect()
    try:
        con.register("drop_ids", _ids_table(spec.drop_tracks))
        con.register("keep_ids", _ids_table(spec.keep_tracks))
        players, _roles, ball = load_paths(con, path, meta.total_frames)
        sprints: list[EventOut] = []
        for p in players:
            sprints.extend(sprint_events(p, fps, spec.speeds.sprint_mps, spec.speeds.sprint_min_s))
        events = sprints + _spec_events(spec)
        rows = period_metrics(
            players,
            ball,
            events,
            periods,
            fps,
            spec.speeds.high_speed_mps,
            spec.speeds.involvement_radius_m,
            meta.duration_ms,
        )
        metrics = [
            {
                "trackId": m.track_id,
                "period": m.period,
                "metric": m.metric,
                "value": _clip(m.value),
                "confidence": round(m.confidence, 2),
            }
            for m in rows
            if m.track_id in keep
        ]
        windows = window_rows(
            con,
            path,
            fps,
            meta.duration_ms,
            spec.window_ms,
            spec.speeds.high_speed_mps,
            [s for s in sprints if s.track_id in keep],
        )
        present = presence(con, path, fps, periods)
        together = together_rows(con, path, fps, periods)
    finally:
        con.close()
    edges = pass_edges(events, keep, periods)
    nodes, team = network_rows(edges, present)
    return {
        "schemaVersion": SCHEMA_VERSION,
        "kind": "tracking",
        "op": "recompute",
        "file": file_facts(path).to_wire(),
        "metrics": metrics,
        "windows": windows,
        "passEdges": edges,
        "togetherEdges": together,
        "network": nodes,
        "team": team,
    }
