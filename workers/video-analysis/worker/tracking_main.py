"""A tracking job (ADR 0080): recompute a match's numbers from its tracking file, or rewrite the file
without the tracks no one may keep. The Doha CPU job runs it (``worker.batch``, kind ``tracking``);
it reads no video and needs no detector.

    python -m worker.tracking_main --job spec.json --in tracking.parquet --out result.json \
        [--parquet-out rewritten.parquet]

Exit 0 with the result written; 3 when the spec is refused; 4 when the file is not a tracking file.
"""

from __future__ import annotations

import argparse
import json
import sys
from typing import Optional

from pydantic import ValidationError

from .tracking.recompute import recompute
from .tracking.schema import SCHEMA_VERSION, TrackingSpec, validate_tracking_result
from .tracking.store import TrackingFileError, rewrite_without

SPEC_REFUSED = 3
FILE_REFUSED = 4


def run_tracking(raw_spec: dict, in_path: str, parquet_out: Optional[str] = None) -> dict:
    """One tracking job: the checked result (wire form)."""
    spec = TrackingSpec.model_validate(raw_spec)
    if spec.op == "rewrite":
        if not parquet_out:
            raise ValueError("a rewrite needs somewhere to write the new file")
        facts = rewrite_without(in_path, parquet_out, spec.drop_tracks)
        result = {
            "schemaVersion": SCHEMA_VERSION,
            "kind": "tracking",
            "op": "rewrite",
            "file": facts.to_wire(),
            "droppedTracks": sorted(set(spec.drop_tracks)),
        }
    else:
        result = recompute(spec, in_path)
    return validate_tracking_result(result).to_wire()


def cli(argv: Optional[list[str]] = None) -> int:
    ap = argparse.ArgumentParser(description="Academorix tracking job (recompute or rewrite)")
    ap.add_argument("--job", required=True, help="path to the tracking spec JSON")
    ap.add_argument("--in", dest="in_path", required=True, help="the tracking file (Parquet)")
    ap.add_argument("--out", required=True, help="where to write the result JSON")
    ap.add_argument("--parquet-out", help="a rewrite: where to write the new tracking file")
    args = ap.parse_args(argv)
    with open(args.job, encoding="utf-8") as fh:
        raw = json.load(fh)
    try:
        result = run_tracking(raw, args.in_path, args.parquet_out)
    except (ValidationError, ValueError) as e:
        if isinstance(e, TrackingFileError):
            print("tracking: the file is not a tracking file", file=sys.stderr)
            return FILE_REFUSED
        print("tracking: the spec is refused", file=sys.stderr)
        return SPEC_REFUSED
    with open(args.out, "w", encoding="utf-8") as fh:
        json.dump(result, fh, separators=(",", ":"))
    return 0


if __name__ == "__main__":
    raise SystemExit(cli())


__all__ = ["run_tracking", "cli"]
