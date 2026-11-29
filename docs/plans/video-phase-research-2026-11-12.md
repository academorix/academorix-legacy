# Phase 5 video and performance intelligence: research (2026-11-12)

Research for phase 5 of `docs/plans/ai-full-scope-2026-11-11.md` (section 9). It checks the
options against vendor docs, licences and price lists, and gives a recommended stack and a staged
plan. **This is research only. No product code comes with it, and nothing here is decided until
the owner signs off.**

Read first: `docs/plans/ai-full-scope-2026-11-11.md` (sections 1, 9 and 10), `docs/AI.md` (sections 3
and 4 on cost and pricing), `docs/specs/055-academy-community/decisions.md` (CD-2, CD-3 on the video
provider).

Owner decisions this file follows: no face recognition. Use an Apache-licensed detector unless an
Ultralytics licence is bought. Video storage is proposed for the UAE region (`me-central-1`). Each
child needs a separate guardian consent for video analysis. Under-18 athletes get no direct AI. The
Claude API runs inference in the United States.

How prices were checked: AWS prices come from the public AWS Price List files for `me-central-1`
(published 2026-11-10 and 2026-11-11). Regional availability comes from the AWS service endpoint pages
and the AWS SDK's public endpoint file (`botocore/data/endpoints.json`, `develop` branch,
2026-11-12). Camera prices come from vendor and reseller pages and change often. Treat every price
as a rough guide, not a quote.

---

## 0. What this research changes in the scope

Six findings change what section 9 of the full-scope plan says or assumes:

1. **IVS and Kinesis Video Streams are not in the UAE region.** IVS low-latency and real-time run in
   7 regions, none of them in the Middle East (nearest: Mumbai, Frankfurt). Kinesis Video Streams runs
   in Bahrain (`me-south-1`), not the UAE. The pipeline row "Ingest: AWS Kinesis Video Streams or
   IVS" and spec 055 CD-2 ("AWS IVS … in-region with S3") both clash with the UAE storage default.
   The UAE region does list **MediaConnect, MediaLive, MediaPackage v2, MediaConvert and S3**. See
   section 6.
2. **The UAE region has no `g4dn` GPUs.** The GPU choices there are `g5` (NVIDIA A10G), `g6`
   (NVIDIA L4), `g6e` (NVIDIA L40S) and `p5en`. In SageMaker, only the `ml.g5` family is listed for
   hosting, batch transform and processing in the UAE.
3. **Only part of RF-DETR is Apache-2.0.** The Nano, Small, Medium and Large detectors are Apache-2.0.
   XL, 2XL and the smallest sizes (Atto, Femto, Pico) use Roboflow's PML 1.0 licence, which needs a
   paid add-on to self-host commercially.
4. **SoccerNet footage is research-only.** Its videos are released under an NDA for research use, so
   we can't train a commercial model on them without written permission. We need our own labelled,
   consented footage (section 9).
5. **Video cost does not fit inside the AI allowance.** At the proposed rate (1 credit ≈ US$0.01 of
   provider cost), one analysed match minute costs about 5 credits. A 50-minute youth match is about
   250 credits, so the default 1,000 credits per academy would cover about 4 matches a month. Video
   needs its own allowance (section 7).
6. **Our upload path stops at 10 MB.** `services/platform/files/upload.ts` sends bytes through our API
   with a 10 MB cap (`MAX_BYTES`), because the managed bucket has no CORS rule for browser uploads.
   A full match is gigabytes, so phase 5a needs a resumable, direct-to-bucket multipart upload path.

---

## 1. Object detectors and their licences

We need a detector that finds players, referees, goalkeepers and the ball. The licence matters
because Academorix is a closed SaaS.

| Detector | Licence | COCO accuracy and speed (vendor figures) | Notes |
| --- | --- | --- | --- |
| **Ultralytics YOLO11 / YOLOv8 / YOLO26** | **AGPL-3.0**, or a paid Ultralytics Enterprise licence | strong and fast; well documented | Ultralytics says an Enterprise licence "is required if you want to use Ultralytics YOLO without open-sourcing your entire project". Its FAQ says "All Ultralytics YOLO trained models fall under the AGPL-3.0 License by default", so this covers our own fine-tuned weights too. No public price: quotes only, "tailored to each organization's size and specific use case". One licence covers YOLO26, earlier versions and new releases during the term. Roboflow is an authorised reseller, but its commercial rights cover Roboflow cloud deployment; self-hosting is an Enterprise add-on. |
| **RF-DETR** (Roboflow) | **Apache-2.0** for Nano, Small, Medium, Large (detection), all segmentation sizes and keypoint (preview). **PML 1.0** for Atto, Femto, Pico, XL, 2XL | COCO AP50:95 on a T4 with TensorRT FP16: Nano 48.4 (2.3 ms), Small 53.0 (3.5 ms), Medium 54.7 (4.4 ms), Large 56.5 (6.8 ms) | Best accuracy for its speed among the permissive options. Roboflow's leaderboard lists a separate small-object AP of 25.3 (Nano) to 37.4 (Large). Small objects are the weak spot for every model. |
| **RT-DETR / RT-DETRv2** (Baidu, `lyuwenyu/RT-DETR`) | **Apache-2.0** | RT-DETRv2-S 48.1 AP at 217 FPS; RT-DETRv2-L 53.4 AP at 108 FPS (T4, TensorRT FP16, 640 px) | Mature, many exports. RT-DETRv4 came out on 2025-11-18; its licence was not checked. |
| **YOLOX** (Megvii) | **Apache-2.0** | older (2021); lower accuracy than the two above | Simple and very light. A fallback for small edge devices. |

**The ball is the hard part.** In a wide view of a full pitch the ball is only a few pixels across.
Published work agrees that ball detection is the main weakness even when players are tracked well.
Tiled ("sliced") inference raises ball recall a lot but costs several times the compute. One student
project saw 5× the run time with tiling. One 2026 conference paper reports 89.3% ball detection at
about 20 FPS using tiling with a YOLOv8, ByteTrack and TensorRT stack (self-reported). No independent,
controlled benchmark exists for youth footage. We have to measure on our own test set.

**Recommendation:** RF-DETR Medium or Large (Apache-2.0) as the main detector, fine-tuned on our
footage, with RT-DETRv2 as the second candidate in the bake-off. For the ball, run a second pass:
tiled detection on the full-resolution frame, plus a ball tracker that fills short gaps. Don't use
Ultralytics code or weights anywhere in the pipeline (including YOLO-pose) unless the Enterprise
licence is bought. That matches the owner's default.

## 2. Multi-object tracking and jersey numbers

### Tracking

| Tracker | Licence | Notes |
| --- | --- | --- |
| **ByteTrack** (`ifzhang/ByteTrack`) | **MIT** | 80.3 MOTA, 77.3 IDF1 on the MOT17 test set. Motion only, fast. |
| **BoT-SORT** (`NirAharon/BoT-SORT`) | **MIT** (index listing; based on ByteTrack and FastReID) | Adds camera-motion compensation and optional appearance re-identification (ReID). Better through occlusions. |
| **Roboflow `trackers`** | **Apache-2.0** | One package with SORT, ByteTrack, OC-SORT, C-BIoU, BoT-SORT (with ReID) and McByte. On SportsMOT: BoT-SORT with ReID scores 77.8 HOTA against 73.8 without. Its README points out that BoxMOT, a common alternative, is AGPL-3.0. |

Recommendation: start with ByteTrack from the Apache-2.0 `trackers` package, then try BoT-SORT with
ReID for crowded phases such as corners. The ReID here is appearance matching (kit, build) within one
match only. It is never matched across matches and never uses faces.

### Jersey-number OCR

| Option | Licence | Evidence |
| --- | --- | --- |
| **PARSeq** (`baudm/parseq`) | Mostly **Apache-2.0** (bundled ABINet is BSD, CRNN is MIT) | The best public pipelines use it. One reports 87.4% on soccer tracklets and 91.4% on hockey images. That pipeline adds a "legibility" filter and pose-based torso crops. |
| **PaddleOCR PP-OCRv5** | **Apache-2.0** | A general OCR toolkit, good for scoreboards and printed text. No like-for-like jersey benchmark against PARSeq was found. |

What works in the papers: (1) crop the torso using pose keypoints, (2) skip blurry or side-on crops
with a legibility classifier, (3) read the number per crop, and (4) vote across the whole track. Team
comes from kit-colour clustering. **The coach confirms who is who before anything reaches a family**,
as the scope requires. No face recognition.

Note: SoccerNet's jersey dataset (4,064 tracklets) is the standard benchmark, but its video is
research-only under an NDA (finding 4).

## 3. Pose estimation for the kicking foot

| Model | Licence | Figures | Fit |
| --- | --- | --- | --- |
| **RTMPose** (OpenMMLab `mmpose`; light wrapper `rtmlib`) | **Apache-2.0** (both) | RTMPose-m: 75.8 AP on COCO, 90+ FPS on an Intel i7-11700 CPU, 430+ FPS on a GTX 1660 Ti (11.06 ms CPU, 2.29 ms GPU per person crop). RTMO-l (one-stage, many people): 74.8 AP, 141 FPS on a V100 | **Match footage.** Runs on player crops from the tracker. |
| **MediaPipe Pose Landmarker** (Google) | **Apache-2.0** | 33 landmarks including heel and foot index; several people possible (`numPoses`); "optimized for on-device, real-time fitness applications"; inputs 224×224 and 256×256 | **Close-range drills on a phone** (one athlete filmed near the camera). Not suited to a wide match view where a player is 40–80 px tall. |

**How reliable is left or right foot detection?** Not reliable enough to show without care:

- In a large error study of multi-person pose, left/right "inversions" are most common in the lower
  body, because legs hide each other and the cues for left and right are weak.
- Small or blurred players can come out "flipped 180°", with left and right swapped. Soccer
  orientation work had to add a front, side or back classifier to catch this.
- No published study gives a left/right foot error rate for youth match footage. We must measure it
  ourselves (section 9).

Recommendation: treat kicking foot as **experimental**, as the scope says. Infer it only at a
detected touch, shot or pass: the ankle keypoint nearest the ball at contact, checked across several
frames and against body orientation. Store a confidence with every value. Show it to coaches only,
labelled "experimental", until it meets the target in section 9. Families never see it in 5a. A
phone-filmed close-range drill ("10 shots, left foot") with MediaPipe or RTMPose is a better first
product for foot data than match footage.

## 4. Pitch calibration (pixels to metres)

To measure distance, speed and heatmaps we map image pixels to pitch coordinates with a
**homography** (a 3×3 transform, solvable from 4 or more known points on a flat pitch).

- **Fixed camera (5a default):** the camera doesn't move, so one homography per session is enough. The
  simplest, most reliable option is **coach-assisted**: the app shows the first frame and the coach
  taps 4–8 known points (corners, penalty-box corners, halfway line ends). The pitch size comes from
  `sport(key)`; Coach Studio already draws grounds to scale. Solving it with OpenCV takes no ML.
  Automatic keypoints then only *check* that the camera hasn't been knocked.
- **Moving or auto-panning camera:** needs per-frame calibration from detected pitch keypoints and
  lines. Open references: the SoccerNet 2023 calibration winner (keypoints plus lines plus geometric
  constraints, `NikolasEnt/soccernet-calibration-sportlight`) and "No Bells, Just Whistles" (a keypoint
  grid from pitch geometry, `mguti97/No-Bells-Just-Whistles`). Check the licences of both repos
  before use; they were not confirmed here. Both are trained on SoccerNet data, so they're for
  benchmarking only (finding 4).
- **Youth pitches differ.** Small-sided pitches, cones instead of lines, and shared multi-pitch fields
  all break models trained on broadcast footage. That is one more reason to use coach taps for 5a.

The end-to-end benchmark for the whole chain (detect, track, identify, calibrate) is SoccerNet Game
State Reconstruction. The 2024 winner scored 63.81 GS-HOTA against a 23.36 baseline. Even the best
systems get a lot wrong on broadcast video, which is another reason to keep the coach-review step.

## 5. Cameras and capture for academies

Analysis needs **one stable view of the whole pitch**. An auto-panning "broadcast" view is good to
watch, but it loses off-screen players and needs per-frame calibration. When an all-in-one camera is
considered, check whether the vendor lets the academy **download the full panoramic recording** for
our pipeline. That was not confirmed for any vendor below.

| Option | Rough price (USD) | Subscription | Fit for our analysis |
| --- | --- | --- | --- |
| **Phone on a tripod**, filmed from high up at the halfway line | the academy's own phone plus a tripod (no vendor price checked) | none | Good for 5a pilots and small academies. Quality depends on the phone, height and stability. Our app can guide the setup. |
| **XbotGo Falcon** (auto-tracking 4K camera) | US$599–699 at launch (March 2026); about US$399 on Kickstarter | "completely subscription-free" | Auto-pans, so it's a moving view. Fine for clips; weaker for full-pitch tracking. |
| **Veo Cam 3** (panoramic AI camera) | US$899 (promotion to 2026-05-28) | required per camera: Team plan US$1,299 a year in the promotion | Panoramic capture. Footage lives on Veo's platform, so check the export terms. |
| **Pixellot Air NXT** (portable AI camera) | US$849–949 at US resellers | required; one draft plan page shows US$588 a year per team | Same export question as Veo. |
| **Trace** (sideline camera, PlayerFocus) | camera leased, not sold | about US$25 a month or US$180 a year per family (press report) | Built around per-family highlights. US leagues only in what was found. |
| **Hudl Focus Outdoor** (fixed, auto-tracking) | quote only; sold in athletic-department packages | yes | A permanent install with broadcast and tactical angles. |
| **Fixed wide IP cameras on a mast** (one or two 4K cameras, stitched) | needs an installer quote | none | Best long-term fit for academies with their own pitches. Fixed, so calibrate once. |

Recommendation for 5a: **phone or any camera file upload**, with a capture guide in the app. Minimum
1080p and 25 fps; 4K helps the ball. Record from as high as is safe, at the halfway line, with the
whole pitch in frame and the camera held still. Leave the camera partner choice open until the 5a
pilot shows what works.

## 6. Ingest and processing on AWS in the UAE (`me-central-1`)

Availability below comes from the AWS endpoint pages and the AWS SDK endpoint file. An endpoint
proves the API exists in the region, not that every feature does. Confirm on AWS's "Capabilities by
Region" page before the ADR.

| Service | In `me-central-1`? | Use |
| --- | --- | --- |
| **S3** | yes | Private bucket for raw video, clips and derived files. Signed URLs only. |
| **MediaConvert** | yes | Playback renditions and clips. Basic tier HD AVC: **US$0.0094 per output minute**. Matches spec 055 CD-3. |
| **MediaLive** | yes | Live encoding for 5b. Single-pipeline HD AVC input under 10 Mbps: US$0.1755 an hour, plus output from about US$0.39 to US$0.99 an hour depending on settings. |
| **MediaConnect** | yes (endpoint) | SRT or RTMP contribution from the field to the cloud for 5b. Price not checked. |
| **MediaPackage v2** | yes | Live HLS packaging for 5b. |
| **AWS Batch** | yes | The GPU job queue for 5a. You pay only for the EC2 it runs. |
| **EC2 GPU** | yes: `g5`, `g6`, `g6e`, `p5en`. **No `g4dn`** | `g6.xlarge` (1× L4, 24 GB): **US$0.988 an hour** on demand. `g5.xlarge` (1× A10G): US$1.234 an hour. `g6e.xlarge` (1× L40S, 48 GB): US$2.283 an hour. |
| **SageMaker** | yes (API); GPU hosting, batch and processing listed for `ml.g5` only | `ml.g5.xlarge` processing or batch US$1.5425 an hour; hosting US$1.7276 an hour. Dearer than Batch on raw EC2 for the same GPU. |
| **ECR, ECS, EKS, Lambda, SQS, Step Functions, GuardDuty** | yes | Containers, orchestration, malware scan of uploads (ADR 0004). |
| **Kinesis Video Streams** | **no** (Bahrain `me-south-1` has it) | Not usable while video must stay in the UAE. |
| **IVS** (low-latency and real-time) | **no** (no Middle East region) | Clashes with spec 055 CD-2's "in-region" reason. |
| **IoT Greengrass** | not confirmed | For 5c device updates; use our own container updater if it's missing. |
| **Rekognition** | no | Not needed. We don't do face recognition. |

S3 Standard in the UAE: US$0.025 per GB-month (first 50 TB). Standard-IA: US$0.0138. Data out to
the internet: about US$0.11 per GB for the first 10 TB a month. The price list's line text says
US$0.117, so confirm on the pricing page. Data into AWS (uploads) is free.

**What this means for the architecture:** for 5a (upload), everything we need is in the UAE: S3,
Batch on `g6`, MediaConvert. For 5b (live), the UAE path is **MediaConnect → MediaLive → MediaPackage
v2** (or our own SRT receiver on ECS). IVS would mean live video leaves the UAE (Frankfurt or Mumbai),
which needs the owner's decision and a DPIA line.

## 7. Cost per match minute and credits

### Assumptions (replace with measured numbers after the 5a pilot)

- One camera, 1080p, about 8 Mbps raw (about 60 MB per minute). 4K at about 20 Mbps is about 150 MB
  per minute.
- Analysis at 10 fps for players (detection, tracking, pose on crops, OCR on selected crops), plus a
  tiled ball pass. Planning figure: **1.5 GPU-minutes per match minute** on `g6.xlarge`, with a range
  of 0.5 to 3. This is an estimate from the vendor latencies in sections 1 and 3 plus decode and I/O
  overhead. It has not been measured.
- Raw video kept 30 days (owner default). One HD playback rendition kept for the same 30 days. Clips
  (about 5% of footage) kept per the academy's retention.
- Viewing: the coach and one assistant watch the full match once. About 20 families watch about 3
  minutes of clips each per 60-minute match.
- Language: the coach report and family summaries use the existing engine at the `docs/AI.md`
  planning figures (US$0.05 per action, US$0.009 per family summary).

### Estimate (US$ per analysed match minute, UAE prices)

| Item | Low | Planning | High |
| --- | --- | --- | --- |
| GPU (`g6.xlarge`, US$0.0165 per GPU-minute) | 0.0082 | **0.0247** | 0.0494 |
| Raw storage, 30 days (1080p; 4K in High) | 0.0015 | 0.0015 | 0.0038 |
| Transcode, one HD rendition (MediaConvert Basic) | 0.0094 | 0.0094 | 0.0094 |
| Egress (viewing) | 0.0062 | 0.0124 | 0.0250 |
| Language (report and summaries, spread over the match) | 0.0020 | 0.0040 | 0.0060 |
| **Total** | **≈ 0.03** | **≈ 0.05** | **≈ 0.09** |

**Measured (AI scope wave 2, 2026-11-12 and 2026-11-13; ADR 0042 "Components and licences").** The
real pipeline (RF-DETR Small, ByteTrack, PaddleOCR on the shirt area, 5 fps) on an Apple M5 laptop
(MPS for the detector, CPU for OCR, unoptimised PyTorch), four runs on a 16.9 s 1080p clip: **2.9-4.4
frames/s end to end, 1.15-1.71 s per video second**, so about **70-100 minutes of machine time per
video hour**; the detector alone ran at 10.5-14.8 frames/s (≈ 20-30 minutes per video hour at 5
fps), and OCR was about half of every run. Projection for `g6.xlarge` (NVIDIA L4, not yet
measured): RF-DETR Small is a few milliseconds a frame there and OCR moves to the GPU, so **about 10
GPU-minutes per video hour at 5 fps, about 20 at 10 fps** (0.17-0.33 GPU-minutes per match minute),
well under the 1.5 planning figure. Until a g6 run is measured, plan on **0.5 GPU-minutes per match
minute** (30 per video hour): about US$0.008 per match minute for the GPU line, which takes the
planning total to about US$0.035 per match minute (≈ 3.5 credits). The tiled ball pass, if added,
roughly doubles the detector share.

GPU and egress are the two numbers to measure first. Spot capacity for Batch could lower the GPU line
(it can be interrupted, and Spot prices were not in the price list).

### Mapping to credits

The scope proposes **1 credit ≈ US$0.01 of provider cost**. On that basis:

- **About 5 credits per match minute** (range 3 to 9).
- **A 50-minute youth match is about 250 credits**, and a 90-minute match about 450.
- With the default **1,000 credits per academy**, AI plus video would cover about 4 matches a month and
  leave nothing for the assistant.

There's a second mismatch: the phase 1 build charges **one credit per question** (phases plan, C2),
not by provider cost. Video has to be charged by cost (minutes × rate), or one match would cost the
same as one question.

**Recommendation (start on this unless the owner says otherwise):** a separate monthly **video
allowance counted in match minutes**, shown in credits at "5 credits per match minute" for clarity,
and kept apart from the assistant's 1,000 credits. Pilot academies get a pilot allowance. Pricing for
video comes after the 5a pilot measures the real cost. The rate is set server-side from measured GPU
minutes, so it can come down as the pipeline gets faster.

## 8. Existing commercial products (reference only)

These show what the market offers. They are **not** proposed for reselling or white-labelling.

| Product | What it does | Model |
| --- | --- | --- |
| **Veo** | Panoramic AI camera, auto-follow video, highlights, analytics add-ons | Hardware plus a required yearly subscription per camera |
| **Pixellot** | Portable (Air NXT) and fixed AI cameras, auto-production, highlights | Hardware plus a subscription |
| **Hudl Focus** | Fixed auto-tracking cameras; broadcast and tactical angles | Sold in athletic-department packages |
| **Trace** | Sideline camera; per-player highlight reels for families (PlayerFocus) | Leased camera, per-family subscription |
| **XbotGo** | Consumer auto-tracking camera | One-off purchase, no subscription |
| **SkillCorner** | Player and ball tracking data from one broadcast or tactical camera, "Data On Demand" for any single-camera video | Enterprise sales (demo only) |
| **Metrica Sports** | Video analysis software and tracking or event data packages | Sales-led |
| **Footbar** (already integrated) | Wearable sensor data, held in `services/coaching/wearables` | Our fusion partner, not a competitor |

What sets Academorix apart is joining video stats with the academy's own records (attendance,
development, Studio plans, wearables) under the academy's consent and access rules, with a per-child
view for families.

## 9. Labelled, consented test set and release targets

### Consent and handling

- Footage only from academies that agree in writing, and only of children with a current guardian
  "yes" for **video analysis** (the new consent kind in the scope). Children without it are blurred in
  the labelling copy, or the clip is left out.
- Labelling is done in-house or by a processor under a DPA, inside the UAE region. No public labelling
  marketplace, and no sending footage to a model provider.
- Labels hold track ids, boxes, keypoints, jersey numbers and events. They never hold names. The
  mapping from number to athlete stays in the academy's records.
- Test footage follows the video DPIA's retention. It's deleted when a consent is withdrawn, and the
  set is re-measured afterwards.

### Size per sport (first round)

Start with **football** in 5a (most demand, and Footbar data for checking distances). Then the other
field and court sports that have `TACTICAL_BOARD`, such as basketball, handball and volleyball, each
with their own camera guide.

| Item | Football (5a) | Each later team sport |
| --- | --- | --- |
| Matches | 20, from at least 5 academies; mixed ages (U8–U18), pitch sizes, daylight and floodlights, phone and fixed camera | 10, from at least 3 academies |
| Labelled frames for detection and tracking | about 6,000 frames (1 per second over 100 minutes, across matches), plus full-rate 10-minute segments for tracking | about 3,000 |
| Ball | every frame of the full-rate segments, marked "visible" or "hidden" | same |
| Jersey numbers | every labelled track | same |
| Pitch points | 4–8 per session | same |
| Kicking foot | 300 labelled touches (left, right, unclear) | where relevant |
| Distance reference | Footbar or a GNSS vest on consenting players in at least 5 matches | court sports: a timed shuttle test |

Split by **academy**, not by frame, so test scores show how the model does at a new academy.

### Accuracy targets before release (proposed; the owner may change them)

| Metric | Target to show coaches (5a beta) | Target to show families |
| --- | --- | --- |
| Player detection (IoU 0.5) | recall ≥ 95%, precision ≥ 95% | same |
| Ball detection (frames where the ball is visible) | recall ≥ 80% | ≥ 85% before any ball-based stat reaches families |
| Tracking | HOTA ≥ 60; ≤ 1 identity switch per player per 10 minutes after coach review | same, after coach confirmation |
| Jersey number (per track, legible tracks) | ≥ 90% | coach confirms every identity anyway |
| Pitch mapping | median error ≤ 1.0 m, 95th percentile ≤ 2.0 m | same |
| Distance per player per match | within ±5% of the reference | same |
| Top speed | within ±1.5 km/h of the reference | same |
| Sprint count | within ±15% | same |
| Events (shots, passes) | precision ≥ 85%, recall ≥ 80% | coach-reviewed events only |
| Kicking foot (clear touches) | ≥ 90%, labelled "experimental" | not shown in 5a; revisit at ≥ 95% |

Every measured number carries a confidence, as the scope says. A number below its target is hidden,
not softened. The eval runs again on every model change, and the release gate follows item 9 of
section 10 in the scope.

## 10. Recommended stack and staged plan

### Stack

| Stage | Choice | Licence |
| --- | --- | --- |
| Upload | Resumable multipart upload straight to a private S3 bucket in `me-central-1` (new path; finding 6), malware scan per ADR 0004 | AWS |
| Queue and jobs | Encore event → AWS Batch job on `g6.xlarge`, container image in ECR (`me-central-1`) | AWS |
| Decode and frames | ffmpeg on the GPU worker (NVDEC) | LGPL build (no GPL-only codecs). Check the build flags. (Corrected 27 Nov 2026: the image's Ubuntu ffmpeg is a GPL build; ADR 0073.) |
| Detection | RF-DETR Medium or Large, fine-tuned (RT-DETRv2 as the challenger) | Apache-2.0 |
| Ball | Tiled pass plus a ball tracker that fills short gaps | our code; check the licence of any slicing library before use |
| Tracking | Roboflow `trackers`: ByteTrack, then BoT-SORT with ReID | Apache-2.0 (ByteTrack and BoT-SORT originals are MIT) |
| Team | Kit-colour clustering per match | our code |
| Jersey OCR | Pose-guided torso crop → legibility filter → PARSeq (PaddleOCR for scoreboards) → vote per track | Apache-2.0 |
| Pose | RTMPose through `rtmlib` on player crops; MediaPipe for phone drills | Apache-2.0 |
| Pitch | Coach taps 4–8 points → OpenCV homography; automatic keypoints only check the camera hasn't moved | OpenCV Apache-2.0 |
| Events | Rules first (possession, passes, shots, sprints from tracks plus ball) | our code |
| Fusion | Time-align with Footbar sessions from `services/coaching/wearables` | existing |
| Store | Events and per-player time series in Postgres (RLS), no frames in the database | existing pattern |
| Clips and playback | MediaConvert in `me-central-1`, signed URLs | AWS |
| Language | Existing engine writes reports from the stored stats (tools only); no video or frames sent to a model by default | existing (US inference) |

### Staged plan

**Before any build (gate 0):**

1. Video-analysis DPIA, and the "video analysis" consent kind in en / ar / ru (Arabic and Russian are
   DRAFTS for the owner's native read).
2. ADRs: video pipeline (this stack), detector licence (Apache by default), live ingest provider (the
   UAE path against IVS), video allowance and credits.
3. Settle the clash between spec 055 CD-2 and the UAE region (finding 1).
4. Pilot academies and the first round of the football test set (section 9).

**5a: recorded match upload (first release):**

- Coach uploads a match from the phone or console. The app guides camera placement, and the coach
  taps pitch points.
- Batch GPU job: detection, tracking, team, jersey OCR, pitch mapping, rule-based events, Footbar
  fusion.
- Coach review screen: confirm identities, fix swaps, approve key events. Nothing reaches families
  before this.
- Outputs: coach match report and per-player stats (distance, sprints, heatmap, involvement), with a
  confidence on each. After review, families get their own child's summary and clips only.
- Metered as video minutes (section 7).
- Gate to leave 5a: the section 9 targets met on the held-out academies; cost per match minute
  measured.

**5b: multi-camera and live ingest:**

- SRT from field cameras → MediaConnect → MediaLive → MediaPackage v2, all in `me-central-1`. Segments
  go to S3 and are analysed in near real time, so stats are ready soon after the final whistle.
- Two-camera stitching or per-camera homography for larger pitches.
- The same coach review step before families see anything.
- Gate: live ingest stable for a full season of pilot matches; the cost model updated.

**5c: on-site edge for a live coach view:**

- An NVIDIA Jetson at the pitch runs detection and tracking with TensorRT. The Orin Nano Super
  developer kit was US$249 at launch (67 TOPS) and suits a one-camera proof. The AGX Orin 64 GB kit is
  about US$2,000 at US retail and suits multi-camera use. Add an enclosure, power and network.
- Raw video stays on site and is deleted after the match. Only events, stats and chosen clips go to
  the UAE region.
- Live coach view on a tablet during the match: shape, distances, sprint load. No family-facing live
  stats.
- Gate: on-site accuracy within 5% of the cloud pipeline on the same footage; a way to update devices
  (Greengrass if available in the region, else our own updater).

## Open questions for the owner (recommended default in brackets)

1. Live ingest when IVS isn't in the UAE [MediaConnect + MediaLive + MediaPackage v2 in
   `me-central-1`; update spec 055 CD-2 to match].
2. Video allowance [separate monthly match-minute allowance, shown as about 5 credits per minute, not
   taken from the 1,000 AI credits; pricing after the 5a pilot].
3. Detector licence [RF-DETR Apache-2.0 sizes; ask Ultralytics for a quote only if the bake-off shows
   a large gap].
4. First sport [football only in 5a].
5. Kicking foot for families [hidden in 5a; coaches see it as "experimental"].
6. Camera partner [none in 5a; any upload works; choose after the pilot].
7. Full-match playback retention [30 days, same as raw; clips follow the academy's retention].

---

## Sources

Licences and models

- Ultralytics licensing: https://www.ultralytics.com/license ; request form and tiers: https://www.ultralytics.com/request-license ; AGPL text: https://www.ultralytics.com/legal/agpl-3-0-software-license
- Roboflow as Ultralytics licensor: https://roboflow.com/ultralytics
- RF-DETR repository (licences per size, COCO table): https://github.com/roboflow/rf-detr ; small-object AP (leaderboard view): https://playground.roboflow.com/models/roboflow/rf-detr ; release post: https://blog.roboflow.com/rf-detr-nano-small-medium/
- RT-DETR repository: https://github.com/lyuwenyu/RT-DETR
- YOLOX licence: https://github.com/Megvii-BaseDetection/YOLOX/blob/main/LICENSE
- Ball detection and tiling: https://www.arxiv.org/pdf/2602.18504 ; https://redback-operations.github.io/redback-documentation/docs/project-4/Small_Object_Detection/Documentation ; https://arxiv.org/abs/2311.06892v1

Tracking and OCR

- ByteTrack: https://github.com/ifzhang/ByteTrack
- BoT-SORT: https://awesome.ecosyste.ms/projects/github.com%2FNirAharon%2FBOT-SORT ; paper: https://arxiv.org/pdf/2206.14651v1
- Roboflow trackers: https://github.com/roboflow/trackers
- PARSeq: https://github.com/baudm/parseq
- PaddleOCR 3.0 report: https://arxiv.org/abs/2507.05595
- Jersey number pipelines: https://arxiv.org/html/2405.13896v1 ; https://arxiv.org/pdf/2309.06285

Pose

- MMPose (licence): https://github.com/open-mmlab/mmpose ; RTMPose figures: https://github.com/open-mmlab/mmpose/tree/main/projects/rtmpose
- RTMO: https://arxiv.org/html/2312.07526v2 ; rtmlib: https://awesome.ecosyste.ms/projects/github.com%2Ftau-j%2Frtmlib
- MediaPipe (licence): https://github.com/google-ai-edge/mediapipe ; Pose Landmarker: https://developers.google.com/edge/mediapipe/solutions/vision/pose_landmarker
- Left/right errors: https://arxiv.org/pdf/1707.05388 ; https://arxiv.org/pdf/2003.00943

Pitch calibration and benchmarks

- SoccerNet 2023 results: https://arxiv.org/pdf/2309.06006 ; calibration winner: https://arxiv.org/html/2410.07401v1
- No Bells, Just Whistles: https://github.com/mguti97/No-Bells-Just-Whistles
- Game State Reconstruction: https://arxiv.org/pdf/2404.11335 ; 2024 results: https://arxiv.org/pdf/2409.10587 ; https://arxiv.org/pdf/2504.06357
- SoccerNet NDA terms as stated by derived datasets: https://huggingface.co/datasets/SimulaMet/SoccerChat ; https://datasets.simula.no/soccernet-echoes/
- FIFA Quality Programme for EPTS: https://inside.fifa.com/innovation/standards/epts/fifa-quality-programme-for-epts

Cameras and edge

- Veo promotion: https://www.veo.com/kick-off-2026 ; Veo pricing: https://www.veo.com/pricing
- Pixellot Air NXT: https://pixellot.tv/products/pixellot-air/ ; reseller prices: https://kellards.com/products/pixellot-air-nxt-portable-tracking-camera-for-soccer-hockey-basketball-and-football , https://videoguys.com/products/pixellot-air-nxt-portable-ai-sports-camera ; draft plan page: https://you.pixellot.tv/plans-draft-different-subscription-pricings
- XbotGo Falcon: https://petapixel.com/2026/01/07/the-hands-free-599-xbotgo-falcon-captures-sports-like-a-tv-broadcaster ; https://xbotgo.com/it/blogs/how-tos/xbotgo-falcon-now-live-on-kickstarter
- Trace: https://www.core77.com/posts/136929/Good-or-Bad-This-System-Records-Entire-Sporting-Matches-But-Highlights-Just-Your-Child
- Hudl Focus Outdoor: https://hudl.com/products/focus/outdoor/football ; FAQ: https://www.hudl.com/solutions/high-school/faq
- SkillCorner: https://skillcorner.com/products/football/xy-tracking-data
- NVIDIA Jetson Orin Nano Super: https://blogs.nvidia.com/blog/jetson-generative-ai-supercomputer ; AGX Orin 64 GB retail: https://www.sparkfun.com/nvidia-jetson-agx-orin-64gb-developer-kit.html

AWS

- IVS regions: https://docs.aws.amazon.com/general/latest/gr/ivs.html
- Kinesis Video Streams regions: https://docs.aws.amazon.com/general/latest/gr/akv.html
- AWS SDK endpoint file (service regions): https://raw.githubusercontent.com/boto/botocore/develop/botocore/data/endpoints.json
- AWS Price List (UAE): EC2 https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonEC2/current/me-central-1/index.csv ; SageMaker https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonSageMaker/current/me-central-1/index.csv ; S3 https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonS3/current/me-central-1/index.csv ; data transfer https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AWSDataTransfer/current/me-central-1/index.csv ; MediaConvert https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AWSElementalMediaConvert/current/me-central-1/index.csv ; MediaLive https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AWSElementalMediaLive/current/me-central-1/index.csv
