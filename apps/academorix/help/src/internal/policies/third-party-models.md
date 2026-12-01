# Third-party models register

ADR 0042 rule 4: every model the product runs is listed here — name, version, source, code licence,
weights licence, what it was trained on, and the SHA-256 of the weights file. A model enters
production only through a reviewed change to this file. Weights are never committed to the repo;
they live in private storage (a developer's `~/.cache/academorix/video-models/` locally, a private
bucket in Google Cloud me-central1 (Doha) later, ADR 0073) and are checked against the hash below
before use.

Status: **draft** (AI scope wave 2, 2026-11-12). Nothing here runs on a cloud yet: the real video
runner (`video.analysis.runner` = `"rfdetr"`) is refused everywhere but a developer machine until the
video DPIA and ADR 0042 are signed.

**Licence ruling (CTO, 27 Nov 2026, ADR 0073; DRAFT for the owner and counsel):** the detector that
ships is RF-DETR Small with the generic COCO weights. The football fine-tune below (and the owner's
v1, not registered) is **not shipped**: its training dataset's frames appear to come from the DFL
Bundesliga Data Shootout competition on Kaggle, whose rules reportedly allow competition use only. It
stays on the owner's Mac only and is listed here as history. The COCO weights' SHA-256 below was
taken from the checkpoint as `rfdetr` 1.12.1 publishes it (its MD5 matched Roboflow's published one)
and is pinned in `workers/academorix/vision-worker/src/worker/detectors/weights.py` and
`infra/video-analysis/src/config.ts`; the worker refuses any other file.

Counsel's licence review of these models, the training dataset and ByteTrack is prepared in
`cbc6fc6270:docs/history/reviews/video-model-licences-2026-11-26/README.md` (ACA-868, draft): two checks stay open there
(the dataset's licence field and where its frames come from).

| Model | Version | Source | Code licence | Weights licence | Trained on | Weights SHA-256 | Used by |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **Not shipped (ADR 0073).** RF-DETR Small, fine-tuned `rfdetr-small-football-v2` (classes ball, goalkeeper, player, referee; one extra logit for the dataset's superclass) | Roboflow training `figentras-workspace/football-players-detection-3zvbc-amqln-2-rfdetr-small-t1`; test mAP50 86.5 %, ball 86.8 % | the owner's Roboflow workspace (trained weights downloaded once) | Apache-2.0 (`rfdetr` 1.12.1) | ours: a fine-tune of the Apache-2.0 RF-DETR Small base (Roboflow lists Nano to Large as Apache-2.0, licensing page of 2026-10-27); see ADR 0042 "Components and licences" for the training data's licence | a fork of Roboflow Universe `roboflow-jvuqo/football-players-detection-3zvbc` (adult professional broadcast frames) | `884bb3517b995369f585d42f17f3512d70c164792810f64f39f5f7307a19c600` | `workers/academorix/vision-worker/src/worker/detectors/rfdetr.py` |
| **Default detector (ADR 0073).** RF-DETR Small base (COCO; classes used: `person` → player candidate, `sports ball` → ball; no referee or goalkeeper class) | `rf-detr-small.pth` as published with `rfdetr` 1.12.1 (`RF_DETR_SMALL`, MD5 `fb37061c1af7bace359c91b723a8d5c1`); register key `rfdetr-small-coco` | Roboflow, `https://repo.roboflow.com/rfdetr/small_coco/checkpoint_best_regular.pth` | Apache-2.0 | Apache-2.0 | COCO | `d81979a9213a2109345158ce9232668df4c1ae52e9b8db3f2ec0a8cbad959b33` | `workers/academorix/vision-worker/src/worker/detectors/rfdetr.py` through `worker/detectors/weights.py` (the default record) |
| PP-OCRv5 mobile text recogniser | `PP-OCRv5_mobile_rec_infer`, paddle3.0.0 build | `paddle-model-ecology.bj.bcebos.com/paddlex/official_inference_model/paddle3.0.0/` | Apache-2.0 (`paddleocr` 3.7.0, `paddlepaddle` 3.3.1) | Apache-2.0 | PaddleOCR's text recognition data | tar `566b9512b34e34a9f0db54d87b51fa5a0b9ed2cf1ab7e49728cc0b8b5a64f414` | `workers/academorix/vision-worker/src/worker/detectors/ocr.py` (read from a local directory; no model hoster is contacted at run time) |

Not models, but in the same pipeline: supervision 0.29.1 ByteTrack (MIT; no weights), ffmpeg (a GPL
build from Ubuntu 24.04, `--enable-gpl` with x264 / x265; run as a separate program, never linked or
distributed; ADR 0073).

Never allowed (ADR 0042): Ultralytics YOLO or anything run through the `ultralytics` package
(AGPL-3.0), BoxMOT (AGPL-3.0), RF-DETR Atto / Femto / Pico / XLarge / 2XLarge (PML 1.0) without the
owner's decision.
