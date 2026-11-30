"""The shared fake tracking results (ADR 0080): what a recompute answers for the fake pipeline's match.

The service's fake path (no tracking file exists when the fake runner analysed a match) loads these,
so the analytics boards have their windows, edges and network numbers in development and staging.
They are made by the real code: the fake pipeline writes its tracking file, the recompute reads it.

    python -m worker.tracking.fixture --out-dir ../../packages/academorix/domain/src/video/fixtures

writes ``tracking-result-v1-home.json`` and ``tracking-result-v1-away.json`` (our side home, or away);
``tests/test_tracking_fixture.py`` fails when they drift from what the code makes.
"""

from __future__ import annotations

import argparse
import json
import os
import tempfile
from pathlib import Path
from typing import Optional

from ..main import run_job
from .recompute import recompute
from .schema import TrackingSpec, validate_tracking_result

HERE = Path(__file__).resolve().parent
TESTS = HERE.parents[1] / "tests"
SIDES = ("home", "away")


def fixture_spec() -> dict:
    """The shared fake job (``tests/job-spec-v1.json``) with the football match data and the tracking file."""
    spec = json.loads((TESTS / "job-spec-v1.json").read_text(encoding="utf-8"))
    match_data = json.loads((TESTS / "match-data-spec-football.json").read_text(encoding="utf-8"))
    return {**spec, "matchData": match_data, "trackingStore": True}


def tracking_spec_for(result: dict, side: str) -> dict:
    """The recompute the service asks for that side: our outfield tracks, the periods, the events."""
    keep = sorted(
        (t["trackId"] for t in result["tracks"] if t["teamSide"] == side and t["role"] != "referee"),
        key=lambda x: int(x[1:]),
    )
    events = [
        {
            k: v
            for k, v in {
                "kind": e["kind"],
                "tMs": e["tMs"],
                "trackId": e.get("trackId") if e.get("trackId") in keep else None,
                "receiverTrackId": e.get("receiverTrackId") if e.get("receiverTrackId") in keep else None,
                "outcome": e.get("outcome"),
            }.items()
            if v is not None
        }
        for e in result["events"]
        if e["kind"] != "sprint"
    ]
    periods = [{"index": p["index"], "startMs": p["startMs"], "endMs": p["endMs"]} for p in result.get("periods", [])]
    return {
        "jobId": f"fixture-tracking-{side}",
        "op": "recompute",
        "keepTracks": keep,
        "periods": periods,
        "events": events,
    }


def build(side: str, work: Optional[str] = None) -> dict:
    with tempfile.TemporaryDirectory(dir=work) as d:
        path = os.path.join(d, "tracking.parquet")
        result = run_job(fixture_spec(), tracking_sink=path)
        spec = TrackingSpec.model_validate(tracking_spec_for(result, side))
        out = recompute(spec, path)
    # The file's SHA-256 depends on the Parquet writer's build: the fixture keeps rows and ids only.
    out["file"] = {**out["file"], "bytes": 0, "sha256": "0" * 64}
    return validate_tracking_result(out).to_wire()


def cli(argv: Optional[list[str]] = None) -> int:
    ap = argparse.ArgumentParser(description="Write the shared fake tracking results")
    ap.add_argument("--out-dir", required=True)
    args = ap.parse_args(argv)
    for side in SIDES:
        text = json.dumps(build(side), indent=2, ensure_ascii=False) + "\n"
        Path(args.out_dir, f"tracking-result-v1-{side}.json").write_text(text, encoding="utf-8")
    return 0


if __name__ == "__main__":
    raise SystemExit(cli())
