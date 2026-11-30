# 0042 — Object detector licence: an Apache-2.0 detector (RF-DETR first), not Ultralytics YOLO, unless an enterprise licence is bought

- Status: Proposed; amended by [ADR 0073](0073-video-analysis-cpu-doha.md) (27 Nov 2026)
- Date: 2026-11-12

> **Amended by ADR 0073 (CTO ruling 27 Nov 2026).** The detector that ships is RF-DETR Small with the
> generic COCO weights (Apache-2.0). The football fine-tunes named below (`rfdetr-small-football-v2`
> and the owner's v1) are **not shipped**: their training frames appear to come from the DFL
> Bundesliga Data Shootout competition on Kaggle, whose rules reportedly allow competition use only.
> v2 stays on the owner's Mac only. ffmpeg in the worker image is a GPL build, not LGPL (corrected in
> the table below).
- Deciders: the owner (pending; the default below is the owner's stated default); drafted by Claude.
  The licence reading needs counsel's confirmation before launch.
- Builds on: ADR 0041 (video analysis pipeline), `cbc6fc6270:docs/plans/ai-full-scope-2026-11-11.md` §9 and §10,
  `cbc6fc6270:docs/plans/video-phase-research-2026-11-12.md` (licences and benchmarks checked)

## Context

- The video pipeline (ADR 0041) needs an object detector for players, goalkeepers, referees, the ball
  and goals. The detector runs on our servers inside a closed-source SaaS. Its licence decides what
  we may ship and what we must publish.
- **Ultralytics YOLO** (YOLOv5, YOLOv8, YOLO11 and the `ultralytics` package) is under **AGPL-3.0**, or
  a paid Ultralytics Enterprise Licence. AGPL-3.0 section 13 extends the source-sharing duty to users
  who reach the program over a network, so a hosted service is covered, not only shipped software.
  Ultralytics states that models trained with its code are also AGPL-3.0 by default, and that SaaS,
  API and cloud products using YOLO need the Enterprise Licence unless the whole solution is published
  under AGPL-3.0 ([ultralytics.com/license](https://www.ultralytics.com/license)). The same applies to
  other models shipped inside the `ultralytics` package (it also contains an RT-DETR implementation).
- **Apache-2.0 options** allow commercial, closed-source and self-hosted use without a fee, with a
  notice and the licence text kept:
  - **RF-DETR** (Roboflow): the Nano, Small, Medium and Large detectors, code and checkpoints, are
    Apache-2.0. The Atto, Femto, Pico, XLarge and 2XLarge sizes are under Roboflow's Platform Model
    License 1.0, which needs a paid add-on for commercial self-hosting
    ([rfdetr.roboflow.com](https://rfdetr.roboflow.com/latest/learn/run/detection/);
    `cbc6fc6270:docs/plans/video-phase-research-2026-11-12.md` §2).
  - **RT-DETR**, the original implementation by its authors (the `lyuwenyu/RT-DETR` repository and
    PaddleDetection): Apache-2.0. Not the copy inside `ultralytics`.
  - **YOLOX** (Megvii): Apache-2.0. Smaller and older; a useful baseline for small or on-site GPUs.
- The owner's default (scope §10): an Apache-licensed detector unless an Ultralytics enterprise licence
  is bought. The supporting models in ADR 0041 are also permissive: ByteTrack (MIT), PaddleOCR
  (Apache-2.0), RTMPose (Apache-2.0).

## Decision

1. **Do not use Ultralytics code or weights** (any YOLO version from Ultralytics, or any model run
   through the `ultralytics` package) unless the owner buys the Enterprise Licence. This includes
   trying them on real footage: a model trained with their code inherits their licence.
2. **RF-DETR Medium or Large (Apache-2.0) is the first candidate; RT-DETRv2 (the authors'
   implementation) the second; YOLOX the small baseline.** All three are fine-tuned on our labelled, consented academy
   footage and compared on the same test set (ADR 0041, rule 9). The winner is the one that meets the
   accuracy targets, with ball recall at a distance weighted highest, inside the GPU-seconds budget
   per match minute. Choice by measurement, not by published benchmarks.
3. **Never use a non-Apache checkpoint by accident.** Only the RF-DETR Nano, Small, Medium and Large
   detectors are allowed; Atto, Femto, Pico, XLarge and 2XLarge are not. Weights are downloaded once, checked against a
   recorded hash and kept in our own private storage. Nothing pulls "latest" at run time.
4. **A model register.** `apps/academorix/docs/src/internal/policies/third-party-models.md` lists each model in use: name, version,
   source URL, code licence, weights licence, the data it was pretrained on, and the hash of the
   weights file. A model enters production only through a reviewed change to this register.
5. **The detector sits behind an interface** (`Detector`: frames in, boxes with class and score out),
   so a different model, or Ultralytics under a bought licence, is a configuration change plus an eval
   run, not a rewrite.
6. **Fine-tuned weights are ours.** Weights we train from an Apache-2.0 base on our own labelled footage
   are kept private, used only for the purpose in the video DPIA, and deleted with the training data
   if consent for that footage is withdrawn (the training set and its retention are part of the
   video DPIA).
7. **Counsel confirms** the reading of AGPL-3.0, PML 1.0 and Apache-2.0 above before 5a launches.

## Consequences

- No licence fee and no duty to publish our product's code.
- We lose the Ultralytics tooling (training CLI, export, trackers in one package). We build a small
  training and export setup around the chosen model, which takes more engineering time.
- Accuracy may be lower or higher than YOLO on our footage; only the test set will tell. If no Apache
  option meets the targets, the Enterprise Licence becomes a cost question for the owner, and the
  interface makes the switch cheap.
- The model register must be kept current; a review of new models checks it.

## Enforcement (2026-11-12)

`ci/scripts/check-ai-deps.mjs` fails the build when `ultralytics` or `boxmot` (both AGPL-3.0) appears
in any `package.json` or in `workers/video-analysis/pyproject.toml` / `requirements*.txt`. The worker
runs a scripted fake detector behind the `Detector` interface (`workers/video-analysis/worker/detectors/`)
by default; the real RF-DETR runner (`"rfdetr"`, wave 2) runs only on a developer machine until this
ADR is signed off.

## Components and licences (AI scope wave 2, 2026-11-12)

The real pipeline behind runner `"rfdetr"` (`workers/video-analysis/worker/real.py`), as built and
run on a developer machine. Shipped code uses only Apache-2.0, MIT and BSD components.

| Component | Version | Licence | Role |
| --- | --- | --- | --- |
| `rfdetr` (RF-DETR Small) | 1.12.1 | Apache-2.0 | detector (code; the Small size is in Roboflow's Apache-2.0 range) |
| Fine-tuned weights `rfdetr-small-football-v2` | Roboflow training `figentras-workspace/football-players-detection-3zvbc-amqln-2-rfdetr-small-t1` | ours (see below) | ball, goalkeeper, player, referee; per-class thresholds 0.33 / 0.62 / 0.22 / 0.60 |
| `supervision` ByteTrack | 0.29.1 | MIT | tracking (deprecated in supervision; the follow-up is `ByteTrackTracker` from Roboflow's Apache-2.0 `trackers` 2.7.0) |
| `paddleocr` / `paddlepaddle` + PP-OCRv5 mobile recogniser | 3.7.0 / 3.3.1 | Apache-2.0 | shirt numbers on the shirt area, read from a local model directory |
| `torch` / `torchvision` | 2.15.0 / 0.29.2 | BSD-3-Clause | runtime |
| `transformers` | 5.22.2 | Apache-2.0 | rfdetr's backbone code |
| `opencv-python-headless` | 5.0.0.93 | Apache-2.0 | resize, homography helpers |
| `numpy` / `pydantic` | 2.3.5 / 2.14.3 | BSD-3-Clause / MIT | maths, the result schema |
| ffmpeg / ffprobe | system build, subprocess only | GPL build: Ubuntu 24.04's package is configured with `--enable-gpl` and links x264 / x265 (ADR 0073); run as a separate program on our own servers, never linked or distributed. Ship the image to anyone only with the GPL source offer, or build an LGPL ffmpeg first | decode at the analysis rate into a pipe |

Hashes and sources are in `apps/academorix/docs/src/internal/policies/third-party-models.md` (the register of rule 4, started
here). `ci/scripts/check-ai-deps.mjs` scans `requirements-ml.txt` too.

**Roboflow terms for the trained weights.** Roboflow's licensing page (version effective
2026-10-27) lists RF-DETR Nano, Small, Medium and Large as Apache-2.0: "yes, anywhere, self-hosted
included, with no license fee"; XL, 2XL, Atto, Femto and Pico are under the Platform Model License
1.0 and need the Enterprise add-on for commercial self-hosting. Our weights are a Small fine-tune,
so the base is Apache-2.0. Roboflow's Terms of Service (last modified 2024-05-03) say the customer
keeps ownership of content it uploads (section 23.B), give Roboflow a licence to use private
project content "for our internal business purposes, such as internal research, optimization,
training and improving the Services" (section 4.b), say nothing specific about downloaded trained
weights, and forbid re-hosting downloaded datasets without permission (section 5). Consequences:
(1) the weights are used only inside our pipeline and never re-hosted as a dataset; (2) because
anything uploaded to Roboflow may be used for Roboflow's own training, **academy footage is never
uploaded to Roboflow** (or any other third party). There is **no training and no evaluation on academy
footage** until that use has its own consent purpose and its own row in the video DPIA (ADR 0073; the
in-region evaluation harness refuses academy footage until then). Counsel confirms (rule 7).

**Training data licence.** The weights were trained on a fork of Roboflow Universe
`roboflow-jvuqo/football-players-detection-3zvbc` (adult professional broadcast frames; classes
ball, goalkeeper, player, referee). Its Universe copies list **CC BY 4.0** (attribution: Roboflow,
"football-players-detection" dataset). The original project page refused the automated check
(HTTP 403, again on 2026-11-13) and the Roboflow connector answered "needs to be connected" on
2026-11-12 and again on 2026-11-13, so the owner confirms the licence field in the Roboflow app (`figentras-workspace` → the project → Overview → License).
The frames are widely reported to come from the DFL Bundesliga Data Shootout competition videos;
if so, that source's terms also apply — owner and counsel to check before production use.

**The dropped class.** The owner's export dropped a class named like Roboflow's export notice
("This dataset was exported…", 4,610 boxes). Whether those boxes were real players needs the
dataset's annotations, which this slice could not open (connector still disconnected on
2026-11-13, no local copy of the export on this machine); left for the owner (Roboflow → the project → Classes → that class → view its images). What the weights show:
the checkpoint has five class logits (id 0 plus ball, goalkeeper,
player, referee as ids 1-4). Over 17 frames of the sample at a 0.01 threshold, id 0 produced **no
detection at all**, while players (id 3) gave 1,371 candidates (331 above 0.3). So the dropped class
carries no learned signal in these weights: it was removed before training, and if its 4,610 boxes
were really players they were simply missing from training (which would lower player recall, not
add a wrong class). The pipeline ignores id 0 either way.

**Measured on this Mac (Apple M5, 16 GB; RF-DETR Small on MPS).** One CC BY-SA 4.0 clip of an adult
international match (France v Germany, 2018, 1080p, 16.9 s; near stands blacked out; kept under
`~/.cache/academorix/video-samples/`, never committed), analysed at 5 frames per second. Four runs
(2026-11-12 and 2026-11-13, other agents' work sharing the machine, so wall clock varies); the table
gives one run of 2026-11-13 and the range:

| Measure | Run of 2026-11-13 | Range over 4 runs |
| --- | --- | --- |
| Frames analysed | 85 (5 fps over 16.9 s, 1920 x 1080) | same |
| Whole run, wall clock (model load, decode, detect, track, OCR, stats) | 23.8 s = **3.6 frames/s**, **1.40 s per video second** | 2.9-4.4 frames/s; 1.15-1.71 s per video second |
| Detector alone (RF-DETR Small, MPS, unoptimised PyTorch) | 6.5 s = **13.0 frames/s** (about 77 ms a frame) | 10.5-14.8 frames/s |
| ByteTrack | 0.10 s | 0.08-0.24 s |
| Shirt-number OCR (PaddleOCR on CPU, about once a second per track) | 11.0 s for 135 reads, 44 numbers read (the biggest stage, 46 % of the run) | 9.6-15.3 s |
| Detections per class (total / per frame) | player 1,779 / 20.9; goalkeeper 10 / 0.12; ball 12 / 0.14; referee 3 / 0.04 | identical every run (deterministic) |
| Tracking stability | 70 tracks started, 39 kept (seen 1 s or more), mean kept track 4.8 s, median 21 people a frame: **1.86 tracks per person** (a hand-held, panning camera breaks tracks; fragments with the same shirt number are joined) | identical every run |
| Numbers confident enough for development (0.7) | 3 of 39 tracks (best top-speed confidence 0.79): only tracks seen most of the clip get there | identical |

Reading: players are found reliably on a wide shot; the ball (a few pixels at this distance) is
found on about one frame in seven at the 0.33 threshold, so ball events and involvements are weak
on a far camera (the research plan's tiled ball pass is the follow-up). Confidence follows how much
of the video a track covers, so on a panning broadcast clip most tracks stay below the family
threshold and become coach-only numbers; a fixed academy camera should keep tracks far longer.
A one-second speed above 12 m/s is treated as a tracking jump (an identity swap, or the camera
panning against a fixed calibration) and never becomes a top speed or a sprint: before that rule
the sample's best track read 12.1 m/s, after it 7.6 m/s. The sample pans, so its metres are
indicative only; venue calibration assumes a fixed camera. Re-measure with
`workers/video-analysis/tests/test_e2e_rfdetr.py` (it writes `last-run-report.json`).

**Through the job API (2026-11-13).** `services/coaching/video-analysis/rfdetr-e2e.test.ts` (opt-in)
uploads the sample, runs the job with runner `"rfdetr"` (about 27-31 s wall clock, 21-25 metered
GPU seconds, 1 credit), gets 39 tracks (15 on our side, 18 with a shirt number read), links the
most confident track to a squad athlete as a coach would, approves the match, and finds the
development readings (top speed 7.6 m/s at confidence 0.79) and a pending PlayerCard suggestion
(PAC 50 → 55, source video) waiting for the coach, alongside two earlier seeded matches.

**Cost from these numbers.** At 5 fps a video hour is 18,000 frames: on this Mac about 70-100 minutes
of machine time (1.15-1.71 s per video second), of which the detector is about 20-30 minutes and OCR
about half. On `g6.xlarge` (NVIDIA L4, not yet measured) RF-DETR Small runs in a few milliseconds a
frame and OCR moves to the GPU, so the projection stays **about 10 GPU-minutes per video hour at 5
fps, about 20 at 10 fps**; the planning figure is **30 GPU-minutes per video hour (0.5 per match
minute)** until a g6 run is measured. Details and the credit mapping:
`cbc6fc6270:docs/plans/video-phase-research-2026-11-12.md` section 7.

## Alternatives considered

- **Buy the Ultralytics Enterprise Licence.** Mature tooling and a large community. A yearly cost, a
  licence tied to one vendor, and terms to renegotiate as usage grows. Kept open: the owner may buy it
  if the Apache options fall short.
- **Use Ultralytics YOLO under AGPL-3.0 and publish our code.** Would require publishing the whole
  solution. Not acceptable for the product. Rejected.
- **RF-DETR sizes under PML 1.0 (Atto, Femto, Pico, XLarge, 2XLarge).** Possibly more accurate, but needs Roboflow's paid add-on
  for commercial self-hosting. Rejected unless the test set shows the core sizes fall short.
- **A hosted detection API from a vendor.** Frames of children would go to another processor. Rejected
  under ADR 0041's privacy rules.
- **Other YOLO forks.** Many carry GPL or AGPL terms or non-commercial weights. Each would need the
  same review. Not pursued while the three Apache-2.0 candidates exist.

## Revival trigger

- None of the Apache-2.0 candidates meets the accuracy targets: the owner decides on the Ultralytics
  Enterprise Licence or the PML add-on.
- A licence changes upstream: re-check the register before upgrading any weights.
