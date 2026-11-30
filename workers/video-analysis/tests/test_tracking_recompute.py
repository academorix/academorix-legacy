"""Recompute parity and the derived tables (ADR 0080 decisions 2 and 5).

Checks: a recompute over the tracking file the analysis wrote reproduces today's numbers exactly —
every per-period number (match data on) and every whole-match number of the result (match data
off) — for the tracks it may report; it reports nothing for a track it was not asked for, and a
dropped track is never read; the 5-minute windows add up to the whole-match distance, high-speed
distance, top speed and sprints; who-played-with-whom counts the seconds two kept tracks shared;
the pass edges count completed passes between kept tracks only; the network numbers are right on a
known graph.
"""

from __future__ import annotations

import json
from collections import defaultdict
from pathlib import Path

import numpy as np
import pytest

from worker.main import run_job
from worker.tracking import network
from worker.tracking.fixture import tracking_spec_for
from worker.tracking.recompute import recompute
from worker.tracking.schema import TrackingSpec, validate_tracking_result
from worker.tracking.store import TrackingMeta, TrackRows, tracking_table, write_tracking

HERE = Path(__file__).parent
SPEC = json.loads((HERE / "job-spec-v1.json").read_text(encoding="utf-8"))
MATCH_DATA = json.loads((HERE / "match-data-spec-football.json").read_text(encoding="utf-8"))
WHOLE = ("distance_m", "high_speed_distance_m", "top_speed_mps", "sprints", "passes", "shots")


def _run(tmp_path, match_data: bool):
    path = str(tmp_path / "tracking.parquet")
    spec = {**SPEC, "trackingStore": True, **({"matchData": MATCH_DATA} if match_data else {})}
    return run_job(spec, tracking_sink=path), path


def _all_outfield(result: dict) -> list[str]:
    return [t["trackId"] for t in result["tracks"] if t["role"] != "referee"]


def _spec(result: dict, keep: list[str], **extra) -> TrackingSpec:
    base = tracking_spec_for(result, "home")
    # The fixture helper keeps one side; parity reads every outfield track the analysis measured.
    base["keepTracks"] = keep
    base["events"] = [
        {k: v for k, v in {
            "kind": e["kind"],
            "tMs": e["tMs"],
            "trackId": e.get("trackId"),
            "receiverTrackId": e.get("receiverTrackId"),
            "outcome": e.get("outcome"),
        }.items() if v is not None}
        for e in result["events"]
        if e["kind"] != "sprint"
    ]
    return TrackingSpec.model_validate({**base, **extra})


@pytest.fixture(scope="module")
def with_match_data(tmp_path_factory):
    return _run(tmp_path_factory.mktemp("md"), True)


@pytest.fixture(scope="module")
def without_match_data(tmp_path_factory):
    return _run(tmp_path_factory.mktemp("plain"), False)


def _rows(rows, keys=("trackId", "period", "metric")):
    return {tuple(r[k] for k in keys): (r["value"], r["confidence"]) for r in rows}


def test_recompute_reproduces_every_number_per_period(with_match_data):
    result, path = with_match_data
    keep = _all_outfield(result)
    out = validate_tracking_result(recompute(_spec(result, keep), path)).to_wire()
    assert result["periodMetrics"], "the fake run measures per period with match data on"
    assert _rows(out["metrics"]) == _rows(result["periodMetrics"])


def test_recompute_reproduces_the_whole_match_numbers(without_match_data):
    result, path = without_match_data
    keep = _all_outfield(result)
    out = recompute(_spec(result, keep), path)
    whole = {(m["trackId"], m["metric"]): (m["value"], m["confidence"]) for m in out["metrics"] if m["period"] == 0 and m["metric"] in WHOLE}
    want = {(m["trackId"], m["metric"]): (m["value"], m["confidence"]) for m in result["metrics"] if m["metric"] in WHOLE}
    assert want and whole == want


def test_only_the_kept_tracks_are_reported(with_match_data):
    result, path = with_match_data
    keep = [t for t in _all_outfield(result) if result["tracks"][int(t[1:]) - 1]["teamSide"] == "home"]
    out = recompute(_spec(result, keep), path)
    for table in ("metrics", "windows", "network"):
        assert {r["trackId"] for r in out[table]} <= set(keep), table
    for e in out["passEdges"]:
        assert e["fromTrackId"] in keep and e["toTrackId"] in keep
    for e in out["togetherEdges"]:
        assert e["aTrackId"] in keep and e["bTrackId"] in keep


def test_a_dropped_track_is_never_read(with_match_data):
    result, path = with_match_data
    keep = ["t2", "t3"]
    full = recompute(_spec(result, keep), path)
    # t4 dropped: kept tracks' own physical numbers are unchanged; nothing about t4 comes back, and
    # it is gone from what the run read (its presence counts nowhere).
    dropped = recompute(_spec(result, keep, dropTracks=["t4"]), path)
    physical = ("distance_m", "high_speed_distance_m", "top_speed_mps", "sprints")
    pick = lambda o: {(m["trackId"], m["period"], m["metric"]): m["value"] for m in o["metrics"] if m["metric"] in physical}
    assert pick(full) == pick(dropped)
    # (`file` describes the stored file as it is; the numbers never mention the dropped track.)
    assert '"t4"' not in json.dumps({k: v for k, v in dropped.items() if k != "file"})


def test_the_windows_add_up_to_the_whole_match(without_match_data):
    result, path = without_match_data
    keep = _all_outfield(result)
    out = recompute(_spec(result, keep), path)
    whole = {(m["trackId"], m["metric"]): m["value"] for m in out["metrics"] if m["period"] == 0}
    sums: dict[tuple[str, str], list[float]] = defaultdict(list)
    for w in out["windows"]:
        sums[(w["trackId"], w["metric"])].append(w["value"])
        assert w["startMs"] % 300_000 == 0
    for tid in keep:
        n = len(sums[(tid, "distance_m")])
        assert n >= 1
        # Each window is rounded to 0.1 m like the whole match: they agree within the rounding.
        assert abs(sum(sums[(tid, "distance_m")]) - whole[(tid, "distance_m")]) <= 0.05 * (n + 1) + 1e-9
        assert abs(sum(sums[(tid, "high_speed_distance_m")]) - whole[(tid, "high_speed_distance_m")]) <= 0.05 * (n + 1) + 1e-9
        assert max(sums[(tid, "top_speed_mps")]) == whole[(tid, "top_speed_mps")]
        assert sum(sums[(tid, "sprints")]) == whole[(tid, "sprints")]


def _meta(frames: int) -> TrackingMeta:
    return TrackingMeta(fps=1.0, total_frames=frames, duration_ms=frames * 1000, pitch_length_m=60, pitch_width_m=40)


def test_who_played_with_whom_counts_shared_seconds(tmp_path):
    # t1 seen 0..9 s, t2 5..14 s, t3 0..2 s: t1+t2 share 5 s, t1+t3 share 3 s, t2+t3 none.
    tracks = [
        TrackRows("t1", "home", "player", np.arange(0, 10), np.column_stack([np.arange(10), np.zeros(10)])),
        TrackRows("t2", "home", "player", np.arange(5, 15), np.column_stack([np.arange(10), np.ones(10)])),
        TrackRows("t3", "home", "player", np.arange(0, 3), np.column_stack([np.arange(3), np.ones(3) * 2])),
    ]
    path = str(tmp_path / "t.parquet")
    write_tracking(tracking_table(tracks, _meta(15)), path)
    spec = TrackingSpec.model_validate(
        {
            "jobId": "j",
            "op": "recompute",
            "keepTracks": ["t1", "t2", "t3"],
            "periods": [{"index": 1, "startMs": 0, "endMs": 7000}, {"index": 2, "startMs": 7000, "endMs": 15000}],
        }
    )
    out = recompute(spec, path)
    got = {(e["aTrackId"], e["bTrackId"], e["period"]): e["seconds"] for e in out["togetherEdges"]}
    assert got == {
        ("t1", "t2", 0): 5,
        ("t1", "t2", 1): 2,  # seconds 5, 6
        ("t1", "t2", 2): 3,  # seconds 7, 8, 9
        ("t1", "t3", 0): 3,
        ("t1", "t3", 1): 3,
    }


def test_pass_edges_and_network_from_reviewed_passes(tmp_path):
    tracks = [
        TrackRows(f"t{i}", "home", "player", np.arange(0, 20), np.column_stack([np.full(20, i), np.zeros(20)]))
        for i in (1, 2, 3)
    ]
    path = str(tmp_path / "n.parquet")
    write_tracking(tracking_table(tracks, _meta(20)), path)
    p = lambda t, a, b, outcome="complete": {"kind": "pass", "tMs": t, "trackId": a, "receiverTrackId": b, "outcome": outcome}
    spec = TrackingSpec.model_validate(
        {
            "jobId": "j",
            "op": "recompute",
            "keepTracks": ["t1", "t2", "t3"],
            "events": [
                p(1000, "t1", "t2"),
                p(2000, "t2", "t3"),
                p(3000, "t1", "t2"),
                p(4000, "t3", "t1", "incomplete"),  # not completed: no edge
                {"kind": "pass", "tMs": 5000, "trackId": "t3", "outcome": "complete"},  # no receiver: no edge
            ],
        }
    )
    out = recompute(spec, path)
    assert out["passEdges"] == [
        {"fromTrackId": "t1", "toTrackId": "t2", "period": 0, "count": 2},
        {"fromTrackId": "t2", "toTrackId": "t3", "period": 0, "count": 1},
    ]
    net = {(r["trackId"], r["metric"]): r["value"] for r in out["network"] if r["period"] == 0}
    # t1 -> t2 -> t3: t2 lies on the one route from t1 to t3, normalised by (3-1)(3-2) = 2.
    assert net[("t2", "betweenness")] == 0.5 and net[("t1", "betweenness")] == 0.0
    assert net[("t1", "passes_made")] == 2 and net[("t2", "passes_received")] == 2
    assert net[("t2", "partners")] == 2
    team = {r["metric"]: r["value"] for r in out["team"] if r["period"] == 0}
    assert team == {"tracks": 3.0, "passes": 3.0, "density": round(2 / 6, 4), "reciprocity": 0.0}


def test_betweenness_on_a_star_and_a_cycle():
    star = [network.Edge("hub", x, 1) for x in ("a", "b")] + [network.Edge(x, "hub", 1) for x in ("a", "b")]
    bc = network.betweenness(["a", "b", "hub"], star)
    assert bc == {"a": 0.0, "b": 0.0, "hub": 1.0}
    cycle = [network.Edge("a", "b", 1), network.Edge("b", "c", 1), network.Edge("c", "a", 1)]
    assert network.betweenness(["a", "b", "c"], cycle) == {"a": 0.5, "b": 0.5, "c": 0.5}
    assert network.team_numbers([], []) == {"tracks": 0.0, "passes": 0.0, "density": 0.0, "reciprocity": 0.0}
