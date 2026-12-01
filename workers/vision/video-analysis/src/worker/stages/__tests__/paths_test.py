"""Sampled positions for "Open this moment in Coach Studio" (``video.studioMoment``)."""

from __future__ import annotations

import copy
import json
from pathlib import Path

import numpy as np
import pytest
from pydantic import ValidationError

from worker.main import run_job
from worker.schema import validate_result
from worker.stages.paths import sample_path

HERE = Path(__file__).parent
SPEC = json.loads((HERE.parents[1] / "__tests__" / "fixtures" / "job-spec-v1.json").read_text(encoding="utf-8"))


def test_sample_nearest_within_half_a_step_else_null():
    # Seen at 0 s, 1 s and 2 s (frames 0, 5, 10 at 5 fps), then hidden until 5 s.
    frames = np.array([0, 5, 10, 25])
    xy = np.array([[1.0, 2.0], [3.04, 4.0], [5.0, 6.0], [9.0, 9.0]])
    out = sample_path(frames, xy, fps=5, step_ms=1000, duration_s=5)
    assert out == [1.0, 2.0, 3.0, 4.0, 5.0, 6.0, None, None, None, None, 9.0, 9.0]


def test_sample_unseen_track_is_all_null_and_step_is_bounded():
    assert sample_path(np.array([]), np.zeros((0, 2)), fps=5, step_ms=2000, duration_s=4) == [None] * 6
    with pytest.raises(ValueError):
        sample_path(np.array([0]), np.zeros((1, 2)), fps=5, step_ms=100, duration_s=4)


def test_paths_only_when_the_spec_asks():
    without = {k: v for k, v in SPEC.items() if k != "paths"}
    assert "paths" not in run_job(without)
    r = run_job(SPEC)
    ids = [p["trackId"] for p in r["paths"]]
    assert ids[-1] == "ball"
    assert set(ids[:-1]) == {t["trackId"] for t in r["tracks"]}
    for p in r["paths"]:
        assert p["stepMs"] == 10000
        assert len(p["xy"]) == 2 * 61  # 0 s .. 600 s every 10 s
    # A player seen the whole match has a position at every sample.
    seen = [p for p in r["paths"] if p["trackId"] == "t2"][0]
    assert None not in seen["xy"]


def test_schema_refuses_bad_paths():
    r = run_job(SPEC)
    for bad in (
        lambda d: d["paths"][0]["xy"].append(1.0),  # odd length
        lambda d: d["paths"][0].update({"trackId": "t999"}),  # unknown track
        lambda d: d["paths"][0]["xy"].__setitem__(0, None),  # half a point
        lambda d: d["paths"][0].update({"stepMs": 100}),  # step too small
        lambda d: d["paths"].append(copy.deepcopy(d["paths"][-1])),  # the ball twice
        lambda d: d["paths"][0].update({"crop": "x"}),  # an extra field
    ):
        d = copy.deepcopy(r)
        bad(d)
        with pytest.raises(ValidationError):
            validate_result(d)
