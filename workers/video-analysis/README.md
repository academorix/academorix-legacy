# Video analysis worker

Phase 5a of the video plan (`docs/adr/0041-video-analysis-pipeline.md`). One Python batch worker:
a job spec in, a `VideoResultV1` JSON out. It is not a web service. The Encore backend
(`services/coaching/video-analysis`) owns the API, permissions, tenancy, consent and credits; this
worker never sees an athlete id, a name or a face.

**Status: skeleton with a fake detector.** Real detection, decoding and GPU runs stay off until the
owner signs off the video DPIA (`docs/policies/dpia-video-analysis.md`, DRAFT) and the detector
licence (`docs/adr/0042-object-detector-licence.md`). The backend's runner flag
`video.analysis.runner` accepts only `"fake"`.

## Stages

| Stage | File | Skeleton | Production |
| --- | --- | --- | --- |
| Frames | `worker/stages/frames.py` | frame times, no pixels | ffmpeg (LGPL build) decodes 5–10 fps into a temp dir deleted when the job ends |
| Detect | `worker/stages/detect.py` + `worker/detectors/` | `FakeDetector` (scripted boxes) | RF-DETR Medium / Large, RT-DETRv2 or YOLOX behind `Detector` (ADR 0042) |
| Track | `worker/stages/track.py` | greedy foot-point tracker within kit colour | ByteTrack from the Apache-2.0 Roboflow `trackers` package |
| Identity | `worker/stages/identity.py` | kit-colour k-means, fake shirt reader | PaddleOCR on shirt crops; the coach confirms who is who |
| Pitch | `worker/stages/pitch.py` | DLT homography from the four corners | pitch keypoints per camera (per frame when it moves) |
| Events | `worker/stages/events.py` | rules: sprints, passes, possession, shots | rules first; learned models later, each with its own eval |
| Metrics | `worker/stages/metrics.py` | distance, high-speed distance, top speed, counts | the same, plus fusion with wearables in the backend |

## Skills challenges (`worker/skills/`, AI scope wave 2)

A second, separate job for one player and one ball in a phone clip of up to 60 s
(`python -m worker.skills.run --job job.json`): `sources.py` turns the clip into keypoints
(`FixtureSource` reads a recorded `KeypointClip`; `RtmposeSource` — ffmpeg decode, RTMPose COCO-17
keypoints via rtmlib / onnxruntime, the Apache-2.0 ball detector from ADR 0042 — refuses until the
video DPIA section 12 is signed), `counters.py` counts keep-ups (the longest run of touches between
drops), bounces and wall passes inside the window, or times the cone dribble line to line, in body
heights so the rules hold at any size, and `schema.py` mirrors `SkillResultV1`
(`packages/academorix/domain/src/video/skills.ts`). Keypoints never leave the job; the result is a
number, a confidence, the counted moments and the doubt flags. Tests run on the recorded keypoint
clips in `tests/fixtures/skills/` (scripted movements with seeded noise; `make_fixtures.py`
regenerates them) — no video and no model. Weights, when they exist, live under
`~/.cache/academorix/video-models`, never in the repository.

Regenerate the shared skills fixture after a deliberate change:

```bash
.venv/bin/python -m worker.skills.run --job <a job naming tests/fixtures/skills/keepups.json> \
  --out ../../packages/academorix/domain/src/video/fixtures/skill-result-v1.json
```

## Rules

- **No face recognition.** No face crops, no appearance embeddings, no photos. Identity is shirt
  number plus a coach's confirmation, and only athletes with a current video-analysis consent can be
  assigned (the backend enforces this). The result schema forbids extra fields, so a result with a
  face or an athlete field is invalid on both sides.
- **No frames or video leave the job.** Frames are temporary files; the result is numbers only.
- **Licences: Apache-2.0, MIT or BSD only.** Never `ultralytics` or BoxMOT (AGPL-3.0), LangChain /
  LangGraph, Kafka clients, graph database drivers or vLLM. `ci/scripts/check-ai-deps.mjs` fails the
  build if any appears in `pyproject.toml` or a `package.json`.

| Dependency | Licence |
| --- | --- |
| numpy | BSD-3-Clause |
| pydantic | MIT |
| pytest (tests) | MIT |
| RTMPose via rtmlib + onnxruntime (skills, production only; not installed yet) | Apache-2.0 / MIT |

## Contract

- Input: a job spec (`tests/job-spec-v1.json` is the fixture): job id, private object key, duration,
  analysis fps, frame size, pitch size (from `sport(key)` and the academy's pitch record), detector
  (`"fake"` only), optional home kit colour.
- Output: `VideoResultV1` (`worker/schema.py`, the pydantic mirror of
  `packages/academorix/domain/src/video/result-schema.ts`). The shared fixture
  `packages/academorix/domain/src/video/fixtures/result-v1.json` is this pipeline's output for the
  fixture spec; vitest and pytest both check it.

## Run

```bash
cd workers/video-analysis
uv venv --python 3.12 .venv && uv pip install --python .venv/bin/python -e ".[test]"
.venv/bin/python -I -m pytest
.venv/bin/python -m worker.main --job tests/job-spec-v1.json --out /tmp/result.json
```

Regenerate the shared fixture after a deliberate change to the fake pipeline:

```bash
.venv/bin/python -m worker.main --job tests/job-spec-v1.json \
  --out ../../packages/academorix/domain/src/video/fixtures/result-v1.json
node ../../packages/academorix/domain/src/video/fixtures/mirror.mjs
(cd ../.. && pnpm exec oxfmt packages/academorix/domain/src/video/fixtures/result-v1.ts)
```

The `Dockerfile` (CUDA base) is for AWS Batch later; CI does not build it.
