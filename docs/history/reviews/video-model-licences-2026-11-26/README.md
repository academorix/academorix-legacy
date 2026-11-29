# Video model and dataset licence dossier (DRAFT for counsel)

> **Ruling 27 Nov 2026 (CTO, ADR 0073; DRAFT for the owner and counsel).** Whatever the answers to
> section 3, the football fine-tunes (v2 and the owner's v1) are not shipped: the detector is RF-DETR
> Small with the generic COCO weights (Apache-2.0). A football detector comes back only as "v3",
> trained on footage we hold the rights to, under its own consent purpose and DPIA row, or with
> written clearance from counsel or the DFL. ffmpeg in the worker image is a GPL build (2.6).

Status: **DRAFT. Not reviewed by counsel. Nothing here is sent anywhere, bought, accepted or switched
on.** Prepared on 26 Nov 2026 for ACA-868 (backlog row V25, Audit A Vision) on the CTO's instruction
of 26 Nov ("apply all recommendations"). It gathers, for one outside reviewer, the licence facts of
every model, dataset and library the real video runner (`video.analysis.runner` = `"rfdetr"`) uses,
and turns the two checks the team could not close into yes/no questions.

Source files (this dossier is a reading guide; where they differ, the source file is the record and
must be corrected in the same change):

- `docs/adr/0042-object-detector-licence.md` (the detector decision, "Components and licences")
- `docs/policies/third-party-models.md` (the model register, ADR 0042 rule 4)
- `workers/video-analysis/requirements-ml.txt` (the pinned versions)
- `workers/video-analysis/README.md` (dependency table)
- `docs/plans/video-model-finding-2026-11-17.md` (the history of the dataset checks)
- `docs/policies/dpia-video-analysis.md` (what the video features do with children's footage)

What is **not** in scope: the privacy assessment of the footage itself (the video DPIA), the hosting
of the worker (ADR 0045), and any Ultralytics, BoxMOT or PML 1.0 model (refused by ADR 0042 and by
`ci/scripts/check-ai-deps.mjs`; none is in the product).

## 1. How the product uses these components

- The worker runs on our own machines only (a developer machine today; a private GPU worker in
  me-central-1 later, ADR 0045). It is a **hosted service**: academies send match video and get back
  numbers; no model, weight file, dataset or worker code is distributed to an academy, a family or
  any other party. No app bundle ships any of it.
- Weights are downloaded once, checked against the SHA-256 in the register and kept in private
  storage. Nothing is fetched from a model hoster at run time.
- Academy footage is never uploaded to Roboflow or any other third party (ADR 0042, "Roboflow terms
  for the trained weights").
- The answers below therefore turn on **commercial use inside a closed-source SaaS, without
  distribution**. If the product ever ships a model on a device or to a customer's own server
  (on-site worker), the "distribution" duties in each row apply and this dossier must be re-read.

## 2. Component sheets

Each sheet gives: what it is, the exact version we pin, the licence and where its text lives,
whether commercial and SaaS use is allowed, and the attribution duty. "Commit" is recorded where we
pin a git commit; for PyPI packages we pin the released version, and the matching upstream tag is
named so the reviewer can read the licence file at that exact point.

### 2.1 RF-DETR code (`rfdetr`)

| Item | Fact |
| --- | --- |
| What | The RF-DETR object detector library (model code, training and inference) by Roboflow |
| Version | `rfdetr==1.12.1` from PyPI (`workers/video-analysis/requirements-ml.txt`); upstream tag `1.12.1` of `github.com/roboflow/rf-detr` |
| Licence | **Apache License 2.0** for the code, file `LICENSE` at the repository root; text: <https://www.apache.org/licenses/LICENSE-2.0> |
| Commercial use | Yes (Apache-2.0 s. 2: perpetual, worldwide, royalty-free copyright licence, including to use and sell) |
| SaaS use | Yes. Apache-2.0 has no network-use clause; running it on our servers is not distribution |
| Patents | Apache-2.0 s. 3 patent grant from each contributor; it ends for us only if we sue over a patent in the work |
| Attribution | Only on redistribution (s. 4): keep the licence, the copyright and NOTICE file, mark changes. Hosted use alone carries none. We list it in the register and in the open-source credits page all the same |
| Caveat | The same repository also carries model sizes under the **Roboflow Platform Model License 1.0** (Atto, Femto, Pico, XLarge, 2XLarge), which needs a paid add-on for commercial self-hosting. We load the Small size only; ADR 0042 rule 3 forbids the PML sizes |

### 2.2 RF-DETR weights

Two weight files are relevant.

| Item | RF-DETR Small base (COCO) | Our fine-tune `rfdetr-small-football-v2` |
| --- | --- | --- |
| What | Roboflow's pretrained Small checkpoint, shipped with `rfdetr` 1.12.1 | The Small base, fine-tuned in the owner's Roboflow workspace on the football dataset (2.3) |
| Version / identity | as shipped with `rfdetr` 1.12.1 | Roboflow training `figentras-workspace/football-players-detection-3zvbc-amqln-2-rfdetr-small-t1`; SHA-256 `884bb3517b995369f585d42f17f3512d70c164792810f64f39f5f7307a19c600` |
| Licence | **Apache-2.0** (Roboflow's licensing page, version effective 2026-10-27: Nano, Small, Medium and Large "yes, anywhere, self-hosted included, with no license fee") | Our own work, built on an Apache-2.0 base; the **training data's licence (2.3) may add duties**, which is open check 1 |
| Commercial / SaaS | Yes | Yes for the base; depends on 2.3 for the data |
| Attribution | Only on redistribution (Apache-2.0 s. 4) | Apache-2.0 duties only on redistribution; plus any attribution the dataset licence carries into the model (open check 1) |
| Roboflow Terms of Service | n/a | Terms of Service last modified 2024-05-03: the customer keeps ownership of uploaded content (s. 23.B); Roboflow may use private project content for its own research and training (s. 4.b); nothing specific on downloaded trained weights; re-hosting downloaded datasets needs permission (s. 5). We use the weights only inside our pipeline and never re-host them or the dataset |

The base weights are not used directly; the fine-tune replaces them. Base weights still form part
of the fine-tune's starting point, so their Apache-2.0 licence matters for it.

### 2.3 The Roboflow football dataset

| Item | Fact |
| --- | --- |
| What | Roboflow Universe project `roboflow-jvuqo/football-players-detection-3zvbc` (classes ball, goalkeeper, player, referee; adult professional broadcast frames). We trained on a fork of it in the owner's workspace (`figentras-workspace`) |
| Version | The fork's version 2 (the `-2-` in the training id above); the original project's version used for the fork is not recorded in the repo |
| Licence field | **Unconfirmed.** Universe copies of the project list **CC BY 4.0** (text: <https://creativecommons.org/licenses/by/4.0/legalcode>). The original project page refused the automated check (HTTP 403, 12 and 13 Nov) and the Roboflow connector was not connected, so nobody has read the licence field of the project we actually forked (the owner reads it in the Roboflow app: the project, Overview, License) |
| Origin of the frames | **Unconfirmed.** The frames are widely reported to come from the videos of the **DFL Bundesliga Data Shootout** competition on Kaggle. If so, that competition's data rules also bind anyone using the frames, whatever licence the Universe copy shows; Kaggle competition rules commonly limit data use to the competition and non-commercial purposes, which would conflict with CC BY 4.0 as re-stated on Universe. Not checked |
| Commercial / SaaS (if CC BY 4.0 alone applies) | Yes. CC BY 4.0 allows commercial use and adaptation, with attribution, and does not reach the model's outputs (match numbers) |
| Attribution (if CC BY 4.0 alone applies) | Credit the creator ("Roboflow", "football-players-detection" dataset), link the licence, say whether changes were made (s. 3(a)). Whether a trained model is an "Adapted Material" that must carry this credit when it is only used, not shared, is open check 1 question (c) |
| Personal data | The frames show adult professional players (identifiable people). Their personal data is outside this dossier's licence question but within the video DPIA's note on training data |

### 2.4 ByteTrack (tracking)

| Item | Fact |
| --- | --- |
| What we run | The ByteTrack algorithm **as re-implemented in Roboflow's `supervision` library** (`sv.ByteTrack`), not the authors' repository. No weights: ByteTrack is an association algorithm on top of the detector's boxes |
| Version | `supervision==0.29.1` (PyPI); upstream tag `0.29.1` of `github.com/roboflow/supervision` |
| Licence | **MIT**, file `LICENSE` at the repository root; text: <https://opensource.org/license/mit> |
| Original | `github.com/ifzhang/ByteTrack` (the paper's authors), also **MIT**; its code is not imported. supervision's implementation credits it |
| Commercial / SaaS | Yes |
| Attribution | Only on redistribution: keep the copyright notice and the licence text in copies or substantial portions |
| Follow-up | supervision deprecated its ByteTrack; the planned replacement is `ByteTrackTracker` in Roboflow's `trackers` 2.7.0 (**Apache-2.0**). Changing to it is a register change, not a new question |

### 2.5 PaddleOCR (shirt numbers)

| Item | Fact |
| --- | --- |
| What | The PaddleOCR library and the PaddlePaddle runtime, with the **PP-OCRv5 mobile text recogniser** model, reading shirt numbers on track crops |
| Version | `paddleocr==3.7.0`, `paddlepaddle==3.3.1` (PyPI); model `PP-OCRv5_mobile_rec_infer`, paddle3.0.0 build, tar SHA-256 `566b9512b34e34a9f0db54d87b51fa5a0b9ed2cf1ab7e49728cc0b8b5a64f414`; upstream tags `v3.7.0` of `github.com/PaddlePaddle/PaddleOCR` and `v3.3.1` of `github.com/PaddlePaddle/Paddle` |
| Licence | **Apache-2.0** for the code of both and for the released PP-OCRv5 weights (PaddleOCR's `LICENSE` file; model card on the PaddleX model list) |
| Training data | Baidu's text recognition data; not documented to the frame level by the publisher. The model only reads digits on our crops |
| Commercial / SaaS | Yes |
| Attribution | Only on redistribution (Apache-2.0 s. 4) |
| Run-time contact | None: the model is read from a local directory; no model hoster is contacted |

### 2.6 Supporting libraries (for completeness)

| Library | Version | Licence | Note |
| --- | --- | --- | --- |
| `torch` / `torchvision` | 2.15.0 / 0.29.2 | BSD-3-Clause | runtime |
| `transformers` | 5.22.2 | Apache-2.0 | rfdetr's DINOv2 backbone code |
| `opencv-python-headless` | 5.0.0.93 | Apache-2.0 | resize, homography |
| `numpy` / `pydantic` | 2.3.5 / 2.14.3 | BSD-3-Clause / MIT | maths, result schema |
| ffmpeg / ffprobe | system build, run as a subprocess | GPL: Ubuntu 24.04's build is configured with `--enable-gpl` and links x264 / x265 ([Debian rules](https://salsa.debian.org/multimedia-team/ffmpeg/-/raw/debian/master/debian/rules)); fine for a hosted subprocess; the GPL source offer applies if the image is ever shipped to a customer or an on-site box (or build an LGPL ffmpeg first) | not linked into our code |

The DINOv2 backbone weights inside RF-DETR are Meta's, released under Apache-2.0; they reach us only
as part of Roboflow's base checkpoint (2.2).

## 3. Open checks for counsel (yes/no)

The team could close every licence question above except two. Each is put as yes/no questions; a
"no" or "unsure" answer keeps the real runner off a production environment (it already is: the
runner is refused everywhere but a developer machine until ADR 0042 and the video DPIA are signed).

### Open check 1: the dataset's licence field

Facts the owner supplies first (from the Roboflow app, `figentras-workspace` and the original
`roboflow-jvuqo` project, Overview, License): the licence shown on each, with a screenshot dated
when taken, filed beside this dossier (not in the repo if it shows account details).

1. (a) Does the licence field of the project we forked read **CC BY 4.0**? **Yes / No** (owner fills;
   counsel checks the screenshot)
2. (b) If yes: may Academorix use weights trained on that dataset inside a closed-source, hosted,
   commercial service without publishing the weights, the dataset or our code? **Yes / No**
3. (c) If yes: is attribution required while the weights are only used on our servers and never
   shared (that is, is hosted use of a trained model a "Share" of "Adapted Material" under CC BY 4.0
   s. 3)? **Yes / No**. If yes, is a credit line in the product's open-source credits page enough?
   **Yes / No**
4. (d) Does Roboflow's Terms of Service s. 5 (no re-hosting of downloaded datasets without
   permission) restrict our use of the trained weights in any way beyond "do not re-host the
   dataset"? **Yes / No**

### Open check 2: where the frames come from

Facts the team supplies first: the dataset's own description or source note on Roboflow, and the
DFL Bundesliga Data Shootout competition's data rules (Kaggle), both read and filed beside this
dossier.

1. (a) Are the dataset's frames taken from the DFL Bundesliga Data Shootout videos (or another
   source with its own terms)? **Yes / No / Cannot tell**
2. (b) If yes: do that source's terms allow the frames to be used to train a model used
   commercially, whatever licence the Roboflow copy states? **Yes / No**
3. (c) If no (or "cannot tell"): may Academorix keep using the current weights while a replacement is
   trained on footage whose licence we hold (the route in `docs/plans/video-model-finding-2026-11-17.md`:
   public-domain or CC clips with a licence note each, or consented academy footage under the video
   DPIA)? **Yes / No**

### Confirmations asked at the same time (not open, but ADR 0042 rule 7 asks counsel to confirm)

1. Apache-2.0, MIT and BSD-3-Clause as read in section 2 allow our hosted, closed-source commercial
   use with no duty to publish our code. **Yes / No**
2. RF-DETR Small, as loaded from `rfdetr` 1.12.1, is under Apache-2.0 and not the Platform Model
   License 1.0. **Yes / No**
3. AGPL-3.0 (Ultralytics, BoxMOT) would reach a hosted service through its section 13, so keeping it
   out (as `check-ai-deps.mjs` does) is necessary. **Yes / No**

## 4. What follows each answer

| Answer | Action (by the team, after counsel's note) |
| --- | --- |
| Check 1 all favourable, check 2 (b) yes | Record the answers in ADR 0042 and the register; add the attribution line (if 1(c) yes) to the credits page; the licence condition of ADR 0042 rule 7 is met |
| Check 1 (a) no | Record the real licence and re-ask (b) to (d) on it |
| Check 1 (b) no, or check 2 (b) no | Retire `rfdetr-small-football-v2`; train a replacement on licensed footage; the real runner stays off production until then |
| Check 2 (c) yes | The current weights may stay in development and the evaluation harness while the replacement is trained; production waits for the replacement |

## 5. Sign-off

**Counsel review**

- Reviewer:
- Date:
- Open check 1 answers: (a) ___ (b) ___ (c) ___ (d) ___
- Open check 2 answers: (a) ___ (b) ___ (c) ___
- Confirmations: 1 ___ 2 ___ 3 ___
- Result: approved / approved with changes (list) / not approved (reason)

**Owner acknowledgement**

- Name:
- Date:
- Note:
