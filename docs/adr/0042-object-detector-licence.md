# 0042 — Object detector licence: an Apache-2.0 detector (RF-DETR first), not Ultralytics YOLO, unless an enterprise licence is bought

- Status: Proposed
- Date: 2026-11-12
- Deciders: the owner (pending; the default below is the owner's stated default); drafted by Claude.
  The licence reading needs counsel's confirmation before launch.
- Builds on: ADR 0041 (video analysis pipeline), `docs/plans/ai-full-scope-2026-11-11.md` §9 and §10,
  `docs/plans/video-phase-research-2026-11-12.md` (licences and benchmarks checked)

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
    `docs/plans/video-phase-research-2026-11-12.md` §2).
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
4. **A model register.** `docs/policies/third-party-models.md` lists each model in use: name, version,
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
skeleton runs a scripted fake detector behind the `Detector` interface
(`workers/video-analysis/worker/detectors/`) until this ADR is signed off.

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
