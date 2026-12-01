"""The shared fake tracking results (``worker/tracking/fixture.py``) are what the code makes today.

The service's fake path loads them (packages/academorix/domain/src/core/video/fixtures); regenerate with
``python -m worker.tracking.fixture --out-dir ../../packages/academorix/domain/src/video/fixtures``.
"""

from __future__ import annotations

import json
from pathlib import Path

import pytest

from worker.tracking.fixture import SIDES, build
from worker.tracking.schema import validate_tracking_result

FIXTURES = Path(__file__).parents[3] / "packages" / "academorix" / "domain" / "src" / "video" / "fixtures"
SHARED = json.loads((FIXTURES / "result-v1.json").read_text(encoding="utf-8"))


@pytest.mark.parametrize("side", SIDES)
def test_the_fixture_matches_the_code(side, tmp_path):
    stored = json.loads((FIXTURES / f"tracking-result-v1-{side}.json").read_text(encoding="utf-8"))
    validate_tracking_result(stored)
    assert build(side, str(tmp_path)) == stored


@pytest.mark.parametrize("side", SIDES)
def test_the_fixture_speaks_for_one_side_of_the_shared_fake_match(side):
    stored = json.loads((FIXTURES / f"tracking-result-v1-{side}.json").read_text(encoding="utf-8"))
    ours = {t["trackId"] for t in SHARED["tracks"] if t["teamSide"] == side and t["role"] != "referee"}
    assert ours
    assert {m["trackId"] for m in stored["metrics"]} == ours
    assert {w["trackId"] for w in stored["windows"]} <= ours
    assert {e["aTrackId"] for e in stored["togetherEdges"]} | {e["bTrackId"] for e in stored["togetherEdges"]} <= ours
    assert stored["passEdges"], "the fake match has completed passes between our players"
