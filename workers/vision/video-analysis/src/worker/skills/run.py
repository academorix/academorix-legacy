"""Skills job spec in -> keypoints -> count -> ``SkillResultV1`` JSON out.

    python -m worker.skills.run --job job.json [--out result.json]

The job spec names the clip only by its private object key, the challenge's counter and window,
and the pose source. Only ``source: "fixture"`` runs until the video DPIA is signed; ``"rtmpose"``
is refused with ``NotConfigured``. The worker never receives or returns an athlete id or a name.
"""

from __future__ import annotations

import argparse
import json
import math
import sys
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from ..stages.frames import NotConfigured
from .counters import score_clip
from .schema import ChallengeSpec, SkillResultV1
from .sources import source_for

# Planning figure: RTMPose-m plus the ball detector at 15 fps on one g6 GPU, about 0.25 GPU-seconds
# per clip second. A real runner reports what AWS Batch measured.
GPU_SECONDS_PER_CLIP_SECOND = 0.25


class SkillJobSpec(BaseModel):
    """One skills attempt to score: the clip, where its keypoints come from, and the challenge."""

    model_config = ConfigDict(extra="forbid", populate_by_name=True, frozen=True)

    attempt_id: str = Field(alias="attemptId", min_length=1, max_length=64)
    object_key: str = Field(alias="objectKey", min_length=1, max_length=512)
    source: Literal["fixture", "rtmpose"] = "fixture"
    challenge: ChallengeSpec


def run(spec: SkillJobSpec) -> SkillResultV1:
    """Score one attempt from its keypoint source (GPU seconds estimated from the clip length)."""
    clip = source_for(spec.source).clip(spec.object_key)
    duration = clip.frames[-1].t_ms / 1000 if clip.frames else 0
    gpu = math.ceil(min(duration, 60) * GPU_SECONDS_PER_CLIP_SECOND)
    return score_clip(clip, spec.challenge, gpu)


def cli(argv: list[str] | None = None) -> int:
    """Score one attempt from a job file and write the result JSON; returns the exit code."""
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--job", required=True)
    ap.add_argument("--out")
    args = ap.parse_args(argv)
    with open(args.job, encoding="utf-8") as fh:
        spec = SkillJobSpec.model_validate(json.load(fh))
    try:
        result = run(spec)
    except NotConfigured as e:
        print(f"not configured: {e}", file=sys.stderr)
        return 2
    text = json.dumps(result.to_wire(), indent=2) + "\n"
    if args.out:
        with open(args.out, "w", encoding="utf-8") as fh:
            fh.write(text)
    else:
        sys.stdout.write(text)
    return 0


if __name__ == "__main__":
    raise SystemExit(cli())
