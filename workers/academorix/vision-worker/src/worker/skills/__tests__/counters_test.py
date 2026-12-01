"""Skills counters on recorded keypoint clips (no video, no model): src/worker/skills/__tests__/fixtures/.

The clips are scripted movements with seeded noise (``make_fixtures.py``); the answers below are
what the script performed. A count must be exact; a time within a tenth of a second.
"""

from __future__ import annotations

import copy
import json
from pathlib import Path

import pytest
from pydantic import ValidationError

from worker.skills.counters import score_clip
from worker.skills.run import SkillJobSpec, cli, run
from worker.skills.schema import (
    AUTO_ACCEPT_CONFIDENCE,
    ChallengeSpec,
    KeypointClip,
    validate_skill_result,
)
from worker.skills.sources import RTMPOSE_NOT_CONFIGURED, skills_decode_command, source_for
from worker.stages.frames import NotConfigured

FIXTURES = Path(__file__).parent / "fixtures"
SHARED = (
    Path(__file__).parents[7]
    / "packages"
    / "academorix"
    / "domain"
    / "src"
    / "core"
    / "video"
    / "fixtures"
    / "skill-result-v1.json"
)


def clip(name: str) -> KeypointClip:
    return source_for("fixture").clip(str(FIXTURES / name))


def spec(counter: str, window: float | None = None) -> ChallengeSpec:
    return ChallengeSpec(counter=counter, windowS=window)


def accepted(r) -> bool:
    return r.confidence >= AUTO_ACCEPT_CONFIDENCE and not r.flags and r.value > 0


def test_keepups_counts_the_longest_run_between_drops():
    r = score_clip(clip("keepups.json"), spec("keepups"))
    # Two runs: 7 touches, a drop, then 12 touches and a drop. The record is 12.
    assert (r.value, r.unit) == (12, "count")
    assert [e.kind for e in r.events].count("touch") == 12
    assert r.events[-1].kind == "drop"
    assert accepted(r)


def test_keepups_with_the_ball_lost_is_flagged_for_the_coach():
    r = score_clip(clip("keepups-ball-lost.json"), spec("keepups"))
    assert "ball_lost" in r.flags
    assert not accepted(r)


def test_someone_else_in_view_is_a_doubt_never_an_identity():
    r = score_clip(clip("keepups-sibling.json"), spec("keepups"))
    assert r.value == 8
    assert "several_people" in r.flags
    assert not accepted(r)


def test_wall_passes_are_counted_inside_the_30_second_window():
    full = score_clip(clip("wall-passes.json"), spec("wall_passes"))
    assert full.value == 20
    r = score_clip(clip("wall-passes.json"), spec("wall_passes", 30))
    # Passes every 1.8 s from 1.4 s: those up to 31.4 s count, the 18th (at 32.0 s) does not.
    assert r.value == 17
    assert all(e.kind == "wall" for e in r.events)
    assert r.events[-1].t_ms - r.events[0].t_ms <= 30_000
    assert accepted(r)


def test_bounces_are_counted_inside_the_window():
    r = score_clip(clip("bounces.json"), spec("bounces", 30))
    # A bounce every 0.52 s from 0.75 s: 58 fall inside 30 s of the first.
    assert r.value == 58
    assert accepted(r)


def test_cone_dribble_is_timed_line_to_line():
    r = score_clip(clip("cone-dribble.json"), spec("course_time"))
    # The hips cross 15 % of the frame at 2.278 s and 85 % at 14.722 s.
    assert r.unit == "s"
    assert r.value == pytest.approx(12.44, abs=0.1)
    assert [e.kind for e in r.events] == ["start", "finish"]
    assert accepted(r)


def test_cone_dribble_without_the_ball_at_the_feet_is_flagged():
    r = score_clip(clip("cone-dribble-ball-lost.json"), spec("course_time"))
    assert "ball_lost" in r.flags
    assert not accepted(r)


def test_cone_dribble_that_never_reaches_the_finish_is_not_finished():
    c = clip("cone-dribble.json")
    cut = KeypointClip(fps=c.fps, width=c.width, height=c.height, frames=c.frames[:120])
    r = score_clip(cut, spec("course_time"))
    assert r.value == 0
    assert "not_finished" in r.flags


def test_no_person_scores_nothing():
    r = score_clip(clip("no-person.json"), spec("keepups"))
    assert r.value == 0
    assert r.confidence == 0
    assert "no_person" in r.flags


def test_a_clip_longer_than_60_seconds_is_cut_and_flagged():
    c = clip("keepups.json")
    late = c.frames[-1].model_copy(update={"t_ms": 61_000})
    long = KeypointClip(fps=c.fps, width=c.width, height=c.height, frames=[*c.frames, late])
    r = score_clip(long, spec("keepups"))
    assert "too_long" in r.flags
    assert r.duration_s <= 61


def test_the_result_carries_no_keypoints_frames_or_ids():
    r = score_clip(clip("keepups.json"), spec("keepups")).to_wire()
    assert set(r) == {
        "version",
        "counter",
        "value",
        "unit",
        "confidence",
        "durationS",
        "framesAnalysed",
        "events",
        "flags",
        "gpuSeconds",
    }
    for extra in ({"pose": {}}, {"frame": "x"}, {"athleteId": "ath_x"}, {"faceEmbedding": [1]}):
        with pytest.raises(ValidationError):
            validate_skill_result({**r, **extra})
    bad = copy.deepcopy(r)
    bad["events"][0]["crop"] = "x"
    with pytest.raises(ValidationError):
        validate_skill_result(bad)


def test_the_job_entry_matches_the_shared_fixture(tmp_path):
    """The backend's vitest reads the same file (packages/.../fixtures/skill-result-v1.json)."""
    job = {
        "attemptId": "ska_fixture",
        "objectKey": str(FIXTURES / "keepups.json"),
        "source": "fixture",
        "challenge": {"counter": "keepups"},
    }
    r = run(SkillJobSpec.model_validate(job)).to_wire()
    assert r == json.loads(SHARED.read_text(encoding="utf-8"))
    assert r["gpuSeconds"] > 0
    jf = tmp_path / "job.json"
    jf.write_text(json.dumps(job), encoding="utf-8")
    out = tmp_path / "out.json"
    assert cli(["--job", str(jf), "--out", str(out)]) == 0
    assert json.loads(out.read_text(encoding="utf-8")) == r


def test_rtmpose_refuses_before_the_dpia(tmp_path):
    with pytest.raises(NotConfigured, match=RTMPOSE_NOT_CONFIGURED):
        source_for("rtmpose").clip("tenant/skills/clip")
    with pytest.raises(NotConfigured):
        source_for("roboflow")
    jf = tmp_path / "job.json"
    jf.write_text(
        json.dumps(
            {
                "attemptId": "ska_x",
                "objectKey": "tenant/skills/clip",
                "source": "rtmpose",
                "challenge": {"counter": "keepups"},
            }
        ),
        encoding="utf-8",
    )
    assert cli(["--job", str(jf)]) == 2


def test_skills_decode_drops_the_sound():
    """A phone clip's sound is never decoded: frames only, audio, subtitles and data dropped."""
    cmd = skills_decode_command("/tmp/job/clip.mp4", "/tmp/job/frames")
    assert cmd[0] == "ffmpeg"
    for flag in ("-an", "-sn", "-dn"):
        assert flag in cmd
    # The audio flag applies to the output (after the input), and the output is still images.
    assert cmd.index("-an") > cmd.index("-i")
    assert cmd[cmd.index("-f") + 1] == "image2"
    assert cmd[-1].endswith(".png")
    assert not any(a in cmd for a in ("-acodec", "-c:a", "-map"))

