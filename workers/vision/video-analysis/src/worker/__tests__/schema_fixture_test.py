"""The pydantic mirror over the shared fixture (vitest checks the same file with zod)."""

from __future__ import annotations

import copy
import json
from pathlib import Path

import pytest
from pydantic import ValidationError

from worker.schema import FAMILY_CONFIDENCE, validate_result

FIXTURE = (
    Path(__file__).parents[6]
    / "packages"
    / "academorix"
    / "domain"
    / "src"
    / "core"
    / "video"
    / "fixtures"
    / "result-v1.json"
)
DATA = json.loads(FIXTURE.read_text(encoding="utf-8"))


def test_fixture_is_valid():
    r = validate_result(DATA)
    assert r.schema_version == 1
    assert r.to_wire() == DATA


@pytest.mark.parametrize(
    "where,extra",
    [
        ("root", {"frames": ["x"]}),
        ("track", {"faceEmbedding": [0.1]}),
        ("track", {"crop": "data:image/png;base64,AAAA"}),
        ("track", {"athleteId": "ath_x"}),
        ("metric", {"athleteName": "Omar"}),
    ],
)
def test_extra_fields_refused(where, extra):
    bad = copy.deepcopy(DATA)
    target = bad if where == "root" else bad["tracks"][0] if where == "track" else bad["metrics"][0]
    target.update(extra)
    with pytest.raises(ValidationError):
        validate_result(bad)


def test_dangling_references_and_ranges_refused():
    bad = copy.deepcopy(DATA)
    bad["metrics"][0]["trackId"] = "t999"
    with pytest.raises(ValidationError):
        validate_result(bad)
    bad = copy.deepcopy(DATA)
    bad["events"][0]["confidence"] = 1.5
    with pytest.raises(ValidationError):
        validate_result(bad)
    bad = copy.deepcopy(DATA)
    bad["schemaVersion"] = 2
    with pytest.raises(ValidationError):
        validate_result(bad)


def test_family_threshold_matches_the_backend():
    assert FAMILY_CONFIDENCE == 0.7
