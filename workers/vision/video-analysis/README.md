# Video analysis worker

Phase 5a of the video plan (`apps/academorix/docs/src/internal/adr/0041-video-analysis-pipeline.md`). One Python batch worker:
a job spec in, a `VideoResultV1` JSON out. It is not a web service. The Encore backend
(`services/vision/video-analysis`) owns the API, permissions, tenancy, consent and credits; this
worker never sees an athlete id, a name or a face.

**Status: fake detector by default; the real pipeline runs on a developer machine.** The backend's
runner flag `video.analysis.runner` is `"fake"` everywhere. `"rfdetr"` runs this worker's real
pipeline (`src/worker/real.py`: ffmpeg → RF-DETR Small → ByteTrack → PaddleOCR → calibration → stats) as
a subprocess of a local venv, and is refused on every cloud. The video is stored in Qatar (Doha) and
processed there by the CPU job (`"cloudrun"`), or, with the owner's assessments
(`video.privacy.assessmentSigned` and `video.privacy.gpuTransferAssessed`), by the GPU job in
`europe-west4` (`"cloudrun-gpu"`), which keeps nothing; `us-central1` is only a declared fallback, off
(`video.gpu.usFallback`). Every cloud run stays off until the owner signs off the video DPIA
(`apps/academorix/docs/src/internal/policies/dpia-video-analysis.md`, DRAFT) and the detector licence
(`apps/academorix/docs/src/internal/adr/0042-object-detector-licence.md`). The AWS Batch path below (GPUs in me-central-1) is history:
ADR 0073 superseded it.

## Stages

| Stage | File | Skeleton | Production |
| --- | --- | --- | --- |
| Frames | `src/worker/stages/frames.py` | frame times, no pixels | `ffmpeg_frames`: ffmpeg subprocess decodes at the analysis rate into RGB arrays over a pipe (nothing on disk) |
| Detect | `src/worker/detectors/` | `FakeDetector` (scripted boxes) | `RfDetrDetector`: RF-DETR Small, the owner's fine-tuned weights, per-class thresholds; `kit.py` reads the shirt colour |
| Track | `src/worker/stages/track.py` / `src/worker/real.py` | greedy foot-point tracker within kit colour | supervision ByteTrack (0.29.x; the Apache-2.0 `trackers` package is the follow-up) |
| Identity | `src/worker/stages/identity.py` | kit-colour k-means, fake shirt reader | `kmeans2_farthest` over outfield kits, goalkeepers by the half they defend; `ocr.py`: PaddleOCR on the shirt area about once a second per track, our side narrowed to the squad's numbers; the coach confirms who is who |
| Pitch | `src/worker/stages/pitch.py` | DLT homography from the four corners | `homography_from_calibration`: the coach's venue landmarks (shares of the frame → metres); none → whole-frame guess and every confidence halved |
| Events | `src/worker/stages/events.py` | rules: sprints, passes, possession, shots | the same rules with the sport's thresholds from the job spec |
| Metrics | `src/worker/stages/metrics.py`, `stats.py` | distance, high-speed distance, top speed, counts | plus minutes on the pitch, involvements and a heat map; paths smoothed over one second first |
| Match data | `worker/stages/matchdata.py` | with a `matchData` block in the job spec (the service sends it only while `video.analysis.matchData` is on): periods (the coach's marks, else the break found in the tracking), passes stamped at release with receiver / end point / direction / outcome (an incomplete pass has no receiver), every event's side and period, press, set pieces, numbers per period and for the whole match | the same stage over the real paths and ball; press and set piece are guesses capped at 0.6; xG is never produced |

## Skills challenges (`src/worker/skills/`, AI scope wave 2)

A second, separate job for one player and one ball in a phone clip of up to 60 s
(`python -m worker.skills.run --job job.json`): `sources.py` turns the clip into keypoints
(`FixtureSource` reads a recorded `KeypointClip`; `RtmposeSource` — ffmpeg decode, RTMPose COCO-17
keypoints via rtmlib / onnxruntime, the Apache-2.0 ball detector from ADR 0042 — refuses until the
video DPIA section 16 is signed), `counters.py` counts keep-ups (the longest run of touches between
drops), bounces and wall passes inside the window, or times the cone dribble line to line, in body
heights so the rules hold at any size, and `schema.py` mirrors `SkillResultV1`
(`packages/academorix/domain/src/core/video/skills.ts`). Keypoints never leave the job; the result is a
number, a confidence, the counted moments and the doubt flags. Tests run on the recorded keypoint
clips in `src/worker/skills/__tests__/fixtures/` (scripted movements with seeded noise; `make_fixtures.py`
regenerates them) — no video and no model. Weights, when they exist, live under
`~/.cache/academorix/video-models`, never in the repository.

Regenerate the shared skills fixture after a deliberate change:

```bash
.venv/bin/python -m worker.skills.run --job <a job naming src/worker/skills/__tests__/fixtures/keepups.json> \
  --out ../../packages/academorix/domain/src/core/video/fixtures/skill-result-v1.json
```

## Rules

- **No face recognition.** No face crops, no appearance embeddings, no photos. Identity is shirt
  number plus a coach's confirmation, and only athletes with a current video-analysis consent can be
  assigned (the backend enforces this). The result schema forbids extra fields, so a result with a
  face or an athlete field is invalid on both sides.
- **No frames or video leave the job.** Frames are temporary files; the result is numbers only.
- **Licences: Apache-2.0, MIT or BSD only.** Never `ultralytics` or BoxMOT (AGPL-3.0), LangChain /
  LangGraph, Kafka clients, graph database drivers or vLLM. `packages/academorix/cli/src/core/scripts/check/check-ai-deps.script.mjs` fails the
  build if any appears in `pyproject.toml` or a `package.json`.

| Dependency | Licence |
| --- | --- |
| numpy | BSD-3-Clause |
| pydantic | MIT |
| pytest (tests) | MIT |
| RTMPose via rtmlib + onnxruntime (skills, production only; not installed yet) | Apache-2.0 / MIT |

The real pipeline adds `requirements-ml.txt` (pinned; installed only into the local venv, never in CI):

| Dependency | Licence |
| --- | --- |
| rfdetr 1.12.1 (RF-DETR Small code) | Apache-2.0 |
| supervision 0.29.1 (ByteTrack, detections) | MIT |
| torch 2.15.0, torchvision 0.29.2 | BSD-3-Clause |
| transformers 5.22.2 (rfdetr's backbone code) | Apache-2.0 |
| opencv-python-headless 5.0.0.93 | Apache-2.0 |
| paddleocr 3.7.0, paddlepaddle 3.3.1 (and the PP-OCRv5 mobile recogniser it downloads) | Apache-2.0 |
| ffmpeg / ffprobe (subprocess, not a Python dependency) | GPL build in the image (Ubuntu 24.04, `--enable-gpl`); never linked or distributed (ADR 0073) |
| Detector weights: the generic RF-DETR Small COCO checkpoint (`rfdetr-small-coco`, the default; `src/worker/detectors/weights.py`) | Apache-2.0 (Roboflow); SHA-256 in `apps/academorix/docs/src/internal/policies/third-party-models.md` |
| Not shipped: the football fine-tune (`rfdetr-small-football-v2`) | training data unclear (ADR 0073); the owner's Mac only, local comparison only |

## Highlight clip step (`video.highlights`)

`src/worker/clips.py` + `src/worker/highlights_main.py`: a `HighlightJobSpecV1` (mirror of
`packages/academorix/domain/src/core/video/highlights.ts`: reels, clip windows, the track ids to keep;
never an athlete id or a name), the raw video inside the job and the tracking stage's person boxes
(`TrackBoxes`, built with `boxes_from_tracks` from the analysis' numbered tracks plus the detections
no track took) in; blurred MP4 clips, one joined reel per player and a `HighlightResultV1` out.

- Everyone not on the keep list is blurred (box blur over the padded box, joined per track over
  one-second buckets); people matched to no track are blurred; a moment with no box data is blurred
  as a whole picture; audio is dropped.
- `check_result` refuses a result that left anyone visible who was not kept, or blurred the featured
  player (the backend checks the same with `checkHighlightResult` and stores nothing of a refused
  result).
- ffmpeg runs as a subprocess (the image's ffmpeg is a GPL build; never linked or distributed).
  Encoders: `libopenh264` (BSD), `h264_nvenc`, else `mpeg4`; never `libx264` / `libx265`.
- The backend's `BatchClipRunner` refuses until the video DPIA (section 14) is signed; locally the
  tests cut synthetic `testsrc2` video only, never academy footage.

```bash
.venv/bin/python -m worker.highlights_main --job spec.json --video match.mp4 --boxes boxes.json --out-dir out/
```

## Tracking store and recompute (`worker/tracking/`, ADR 0080, ACA-2834)

- **The tracking file.** With `trackingStore: true` in the job spec (the service sends it only while
  the academy's `video.analysis.dataPlatform` flag is on and the job runs remotely), the analysis also
  writes every track's position per analysed frame as one Parquet file (`--tracking-out`; the Doha
  CPU job and the EU GPU job upload it as `tracking.parquet` beside the result). Columns: `track_id`,
  `frame`, `t_ms`, `x_m`, `y_m`, `team_side`, `role`, plus the `academorix.tracking` metadata (rate,
  frame count, length, pitch). No other column, ever: a file with one is refused (`store.py`).
- **Recompute** (`python -m worker.tracking_main --job spec.json --in tracking.parquet --out result.json`,
  kind `tracking`, the Doha CPU job only, no weights, no video): DuckDB rebuilds the paths and the same
  stage functions give the same numbers per period (`tests/test_tracking_recompute.py` proves parity);
  DuckDB SQL adds the 5-minute windows and who was on the pitch with whom; `network.py` adds the pass
  network's numbers. Only `keepTracks` are reported; `dropTracks` are never read.
- **Rewrite** (`op: rewrite`, `--parquet-out`): the file again without `dropTracks` (approval keeps
  only the ball and consented players; a consent withdrawal drops that child's tracks). The result
  names what it dropped and the new file's track ids; both sides refuse a file that still holds one.
- **Results** are `TrackingResultV1` (`tracking/schema.py`, mirrored by the domain's `tracking.ts`):
  track ids and numbers only, every model strict.
- **Fake results** for the service's fake path: `python -m worker.tracking.fixture --out-dir
  ../../packages/academorix/domain/src/video/fixtures` (`tests/test_tracking_fixture.py` keeps them
  in step with the code).
- Dependencies: `pyarrow` (Apache-2.0) and `duckdb` (MIT), in-process only (the CPU image; the GPU
  image has `pyarrow` only). Never Kafka, a graph database or a vector database
  (`packages/academorix/cli/src/core/scripts/check/check-ai-deps.script.mjs`).

## Contract

- Input: a job spec (`src/worker/__tests__/fixtures/job-spec-v1.json` is the fixture): job id, private object key, duration,
  analysis fps, frame size, pitch size (from `sport(key)` and the academy's pitch record), detector
  (`"fake"` only), optional home kit colour.
- Output: `VideoResultV1` (`src/worker/schema.py`, the pydantic mirror of
  `packages/academorix/domain/src/core/video/result-schema.ts`). The shared fixture
  `packages/academorix/domain/src/core/video/fixtures/result-v1.json` is this pipeline's output for the
  fixture spec; vitest and pytest both check it.

## Run

Layout (Stackra, ACA-2958): the package is `src/worker/` (import name `worker`); tests sit in `__tests__/`
beside their subject as `<name>_test.py`, fixtures in `__tests__/fixtures/`; pytest collects `src/` and
imports test files by path (`--import-mode=importlib`).

```bash
cd workers/vision/video-analysis
uv venv --python 3.12 .venv && uv pip install --python .venv/bin/python -e ".[test]"
.venv/bin/python -I -m pytest
.venv/bin/python -m worker.main --job src/worker/__tests__/fixtures/job-spec-v1.json --out /tmp/result.json
```

Regenerate the shared fixture after a deliberate change to the fake pipeline:

```bash
.venv/bin/python -m worker.main --job src/worker/__tests__/fixtures/job-spec-v1.json \
  --out ../../../packages/academorix/domain/src/core/video/fixtures/result-v1.json
node ../../../packages/academorix/domain/src/core/video/fixtures/mirror.mjs
(cd ../../.. && pnpm exec oxfmt packages/academorix/domain/src/core/video/fixtures/result-v1.ts)
```

### Real pipeline on this machine (runner "rfdetr")

Nothing of this is in the repo: the venv, the weights and the sample live under `~/.cache/academorix/`.

```bash
# One venv for the worker (through the shared heavy.sh when other agents are running).
uv venv --python 3.12 ~/.cache/academorix/video-venv
~/.cache/academorix/video-venv/bin/python -m ensurepip
~/.cache/academorix/video-venv/bin/python -m pip install -r requirements-ml.txt
~/.cache/academorix/video-venv/bin/python -m pip install --no-deps -e .
# Weights (ADR 0073): the generic RF-DETR Small COCO checkpoint, as rfdetr 1.12.1 publishes it
# (rfdetr/assets/model_weights.py, RF_DETR_SMALL), at
# ~/.cache/academorix/video-models/rfdetr-small-coco/rf-detr-small.pth. The worker refuses a file
# whose SHA-256 is not the register's (src/worker/detectors/weights.py):
#   sha256sum ~/.cache/academorix/video-models/rfdetr-small-coco/rf-detr-small.pth
#   # d81979a9213a2109345158ce9232668df4c1ae52e9b8db3f2ec0a8cbad959b33
# ACADEMORIX_DETECTOR_WEIGHTS names the register record (default rfdetr-small-coco). The football
# fine-tune is not shipped: only the evaluation's predict.py may name it, for a local comparison.
# Sample: ~/.cache/academorix/video-samples/sample-adult-football-17s.{webm,mp4} — adult
# professional football only, licence in LICENCE.txt next to it.
~/.cache/academorix/video-venv/bin/python -I -m pytest src/worker/__tests__/e2e_rfdetr_test.py   # opt-in, skips without them
```

`src/worker/__tests__/e2e_rfdetr_test.py` writes `last-run-report.json` next to the sample (frames per second,
detections per class, tracking stability). The backend's opt-in `rfdetr-e2e.test.ts` runs the same
worker through the job API (`video.analysis.runner` = "rfdetr").


## Detector evaluation (`src/worker/evaluation/`, ACA-850)

Compares two weights files (v1 and v2 of the owner's fine-tune) on the same labelled frames: the
supplier's COCO test export and consented academy clips labelled on the analysis machine. Per-class
precision and recall at IoU 0.5 (operating thresholds and a sweep), ID switches, tracks per person,
phantom tracks and shirt-number accuracy, plus an advisory verdict that keeps v1 unless v2 is
clearly better on consented clips. `sets.py`, `scoring.py` and `compare.py` are plain Python (tested
in `src/worker/evaluation/__tests__/evaluation_test.py`); `predict.py` needs the local ML venv and the weights. Label and
prediction files hold boxes, classes, track and shirt numbers only and refuse a name, athlete id,
face or image field. How to run it, the dropped-class note and the footage request:
`cbc6fc6270:docs/history/reviews/video-model-evaluation-2026-11-26/`.

```bash
python -m worker.evaluation.compare --coco supplier=<export>/_annotations.coco.json \
  --pred v1:supplier=v1.json --pred v2:supplier=v2.json --markdown report.md
```

**In Doha (design, ADR 0073):** `doha_job.py` is the in-region evaluation job (a CPU Cloud Run job in
me-central1 over the evaluation bucket, numbers-only report): the generic COCO weights are the
baseline and a later v3 is compared with them on the same clips. `footage_gate.py` refuses academy
footage (`consented_clip`) everywhere, `predict.py --source` included: evaluating on academy clips
needs its own consent purpose and DPIA row first. `family_bar.py` adds the 0.7 family bar and label
agreement. Tests: `src/worker/evaluation/__tests__/eval_doha_test.py` (synthetic only). Design:
`cbc6fc6270:docs/plans/video-eval-doha-2026-11-27.md`.

## AWS Batch (ADR 0045; history, superseded by ADR 0073)

Kept for the record: no video is stored or processed on AWS. `src/worker/batch.py` (`academorix-video-batch`)
was designed as the container's entrypoint on AWS Batch, and the same signed protocol now runs the
Cloud Run jobs below: its `start`
call (signed with the job's enrol token, the only key in its environment, accepted once per Batch
attempt) returns this attempt's key, the spec and presigned URLs to the video (on AWS that was the UAE
bucket); it
checks the model weights' sha256, runs `worker.main`, uploads the result through a presigned PUT,
reports the outcome (signed with the attempt key, held in memory only) and deletes its temporary
directory, also on Batch's SIGTERM (timeout, cancel, spot reclaim). It never holds bucket
credentials. `src/worker/__tests__/batch_test.py` covers it with the network faked.

The `Dockerfile` is multi-stage: `runtime` (CUDA 13.2, the pinned `requirements-gpu.txt`, ffmpeg,
`tini` as PID 1 so SIGTERM reaches the worker, non-root, health check) is never built on a laptop; `test` is a
small CPU image for the unit tests. No weights in any image. The AWS GPU stack that built and ran `runtime`
(`infra/video-analysis`, `apps/academorix/docs/src/internal/runbooks/video-worker.md`) was retired on 27 Nov 2026: Vision runs on GCP
(`infra/gcp-vision`), and `.github/workflows/video-worker.yml` now runs the pytest job only.

GPU image dependencies (`requirements-gpu.txt`, pinned): torch / torchvision (BSD-3-Clause), rfdetr
(Apache-2.0), supervision (MIT), transformers (Apache-2.0), opencv-python-headless (Apache-2.0),
paddleocr / paddlepaddle (Apache-2.0), numpy (BSD-3-Clause), pydantic (MIT), boto3 (Apache-2.0,
weights download only).

## Doha CPU job (Cloud Run in me-central1, ADR 0073)

The same entrypoint (`academorix-video-batch`) runs as the CPU Cloud Run job in GCP me-central1,
where children's footage stays (no GPU there). `VIDEO_RUNNER=cloudrun` and `WEIGHTS_STORE=gcs`
(baked into `Dockerfile.cpu`): the weights come from the Doha models bucket with the job's own
service account (metadata server, no key), SHA-256 checked; the signed protocol is unchanged and the
result says `"runner": "cloudrun"`. `Dockerfile.cpu` has no CUDA and no NVIDIA library (PyTorch CPU
wheels, `requirements-cpu.txt`); ffmpeg is Debian's GPL build, run as a subprocess and never
distributed.

The detector runs on one of four CPU backends (`src/worker/detectors/backends.py`,
`ACADEMORIX_DETECTOR_BACKEND`): `torch` (default), `onnx`, `onnx-int8` (ONNX Runtime dynamic INT8 on
MatMul / Gemm, no calibration frames) or `openvino` (bf16 on AMX). An exported backend is built at
job start from the verified checkpoint into the job's temporary directory. `ACADEMORIX_CPU_THREADS`
sets the threads; `ACADEMORIX_DETECTOR_DEVICE=cpu` keeps PyTorch on the CPU.

- `src/worker/detectors/__tests__/export_parity_test.py` (opt-in: the generic weights and `requirements-cpu.txt` installed)
  checks every backend against PyTorch on synthetic frames; the bars and the first measurement are
  in `backends.py` `PARITY` and the runbook.
- `src/worker/evaluation/cpu_bench.py` measures each backend's stages on the CPU, on the licensed adult
  clip of ADR 0042 only (it refuses anything else and never downloads a video). Owner command and
  the results table: `apps/academorix/docs/src/internal/runbooks/video-worker.md` "The Doha CPU job".

## EU GPU job (Cloud Run in europe-west4, ADR 0073 addendum)

Owner decision 27 Nov 2026: GPU processing in the EU (a US fallback in us-central1, off by default) is
allowed and always disclosed; every stored byte stays in Doha. The same entrypoint runs as the GPU
Cloud Run job from `Dockerfile.gpu` (CUDA 13.2, `requirements-gpu.txt`, ffmpeg, tini, non-root), with
`VIDEO_RUNNER=cloudrun-gpu`, `WEIGHTS_STORE=gcs`, `VIDEO_SOURCE=signed-url` and
`VIDEO_SCRATCH_DIR=/scratch` baked in (the job sets them too; the worker refuses any other combination
for `cloudrun-gpu`).

- **Signed-url mode.** The job's own service account can read no video. `start` answers ONE 15-minute
  V4 signed URL of the one `raw/` object (minted keylessly by the API per attempt); the worker refuses
  several parts, plain http or any host but `storage.googleapis.com` (`input_unavailable`, nothing read).
- **RAM only.** The work directory, the downloaded video, the weights copy and the analysis processes'
  frames (`TMPDIR`) all live under `/scratch`, an in-memory `emptyDir`. Only `result.json` (and a clip
  job's named MP4s) leave it, through the API's signed PUT URLs to the job's outputs in Doha; an upload
  URL under a `raw/` path is refused (`upload_failed`).
- **Deleted at the end.** Every entry under `/scratch` is deleted in the run's `finally`, on success, on
  failure, on a crash and on Cloud Run's SIGTERM; a missing volume stops the job before `start`.
- Tests: `src/worker/__tests__/batch_test.py` (signed-url settings, success and failure leave `/scratch` empty and
  nothing beside it, one Cloud Storage URL only, never a `raw/` write, links never followed).
- **Build context.** `.dockerignore` keeps footage, weights, data and `.env*` files out of every image's
  build context; `src/worker/__tests__/build_context_test.py` fails if any could reach `docker build`, or a Dockerfile
  copies anything but code. **No weights ship in any image** (the generic COCO RF-DETR Small checkpoint,
  Apache-2.0, is downloaded at job start from the Doha models bucket).

## GPU seconds per video hour (ACA-874, analysis machine only)

`src/worker/evaluation/gpu_cost.py` measures what one real job costs on the GPU: `run` times the whole
job the way `src/worker/batch.py` does (wall clock, rounded up, model load included) and appends a
numbers-only record (a short label, device, GPU model, durations, stage seconds; never a path, a
frame or a person); `summary` pools the records into GPU seconds per video hour by device, against
the planning figure of 5,400. The dry-run pack that uses it is
`cbc6fc6270:docs/history/reviews/video-dry-run-oryx-2026-11-26/`. Tests: `src/worker/evaluation/__tests__/gpu_cost_test.py` (no model, no video).
