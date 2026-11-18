# Video detector: why `rfdetr-small-football-v2` is in use (finding, 17 Nov 2026)

Status: a finding and a recommendation only. Nothing was trained, downloaded, uploaded or run for it. Lane `video-day1`, read-only
research. Every claim names its source; "not recorded" means the repository does not say.

## 1. The short answer

The repository records no reason for choosing version 2. No commit, ADR, plan or note compares it with version 1, and the word
"v1" for these weights appears nowhere in the code or history (`git log --all -S"football-v1"` finds nothing). Version 2 simply
became the default because it is the file the owner handed over: the first commit that names it calls it "the owner's
fine-tuned weights" (`434350c1a`, 12 Nov 2026) and every later file copied the name. The Roboflow numbers for both versions are
only in the design lane's status page of 17 Nov (`.claude/worktrees/VIDEO-ANALYSIS-STATUS-2026-11-17.md`, section "The model");
the repository holds one metric for version 2 and none for version 1. So the choice is unexplained, not wrong or right. It
needs to be settled by measuring both on the same clips. Until then **v2 stays the default and no weights go to the cloud.**

## 2. Timeline (all commits by the git author "Pixility, Inc.", co-authored "Claude Opus 5.5")

| When | Commit | What it says about the model |
| --- | --- | --- |
| 12 Nov 20:32 | `e79225aba` | Local runner `rfdetr`: "the real worker ... with the fine-tuned weights under ~/.cache/academorix". No version named. |
| 12 Nov 20:49 | `434350c1a` | Worker built: "RF-DETR Small with the owner's fine-tuned weights ... the extra id 0 being the dataset superclass", per-class thresholds. README line 80/141 and `tests/test_e2e_rfdetr.py:27` first use the name `rfdetr-small-football-v2`. No reason given. |
| 13 Nov 00:15-00:17 | `142282a8c`, `c88c42316`, `824c68ff3` | Runbook, infrastructure pin (key and SHA-256) and the model register. The register (`docs/policies/third-party-models.md:15`) records the Roboflow training `figentras-workspace/football-players-detection-3zvbc-amqln-2-rfdetr-small-t1`, "test mAP50 86.5 %, ball 86.8 %", the SHA-256 `884bb351...c600`, and the per-class thresholds 0.33 / 0.62 / 0.22 / 0.60 (ADR 0042 line 87). The dropped class is first described in ADR 0042 line 122. |
| 13 Nov 02:28 | `b1ea8e7e5` | Roboflow connector re-checked, still unreachable: "the dataset licence and the dropped class stay with the owner". |
| 17 Nov | status page | First place where version 1 (precision 92.4, recall 92.0) and version 2 (73.8, 86.9) sit side by side, from read-only Roboflow list calls. |

Not recorded: who chose version 2, whether version 1 was ever run in the pipeline, and why the owner exported version 2. The "-2-"
in the training name may be Roboflow's version number (inference, not stated anywhere). The register does not say which version or test split its "test mAP50" belongs to.

## 3. What differs between the two, as far as the records say

| | Version 1 | Version 2 (in use) | Source |
| --- | --- | --- | --- |
| Precision / recall (Roboflow test) | 92.4 / 92.0 | 73.8 / 86.9 | status page only; not in the repository |
| mAP50 | not recorded | 86.5 % overall, ball 86.8 % | `third-party-models.md:15` |
| Dataset | not recorded | fork of Universe `roboflow-jvuqo/football-players-detection-3zvbc`, adult broadcast frames (1,887 images per the status page) | ADR 0042 lines 113-118 |
| Classes | not recorded | ball, goalkeeper, player, referee plus a dropped class (4,610 boxes), kept as logit id 0 that never fires | ADR 0042 lines 122-132; `rfdetr.py:61-82` |
| Augmentation, epochs, resolution | not recorded | not recorded | nowhere in the repository |
| Operating thresholds | not recorded | 0.33 / 0.62 / 0.22 / 0.60, origin of these figures not recorded | `rfdetr.py:23`, ADR 0042 line 87 |

The dropped class matters for the gap. If those 4,610 boxes were real players (the owner's open check), version 2 trained
without them (ADR 0042 lines 129-131: "which would lower player recall"). The test split may also lack them, so real players the
detector finds would be counted as false positives and lower precision. This is a hypothesis to check, not a record.
Which of the two versions dropped the class is not recorded.

**What precision and recall mean for the product.**
- A false detection (low precision) becomes a phantom player track: a spectator, a coach, a kit bag. ByteTrack starts a track
  when a box passes its threshold (`real.py:141-146`, activation 0.25, two frames in a row), and only tracks seen at least one
  second are kept (ADR 0042 line 147: 70 started, 39 kept). A phantom that stands still survives, gets a kit colour and a team,
  and the coach must unlink it at review (ADR 0041 lines 56-61).
- A miss (low recall) loses a player for some frames. Tracks break: 1.86 tracks per person on the sample (ADR 0042 line 147),
  shirt numbers are read on shorter tracks, and confidence follows how much of the video a track covers, so fewer numbers reach
  the 0.7 family bar (ADR 0042 lines 150-155). A missed ball removes involvements, possession and shots. Without a venue
  calibration every confidence is halved (`real.py:37-38, 264`), and there is no calibration of the detector's own scores.
- So low recall costs the coach accuracy silently; low precision costs the coach clicks visibly. Neither is free: a model that is
  best on both is needed, and the choice depends on the downstream effect, which has never been measured.

## 4. Why the two sets of numbers may not be comparable

1. **A point against an area.** Precision and recall are one point at one confidence threshold; mAP50 is the area under the
   curve. Roboflow's page does not say in the repository which threshold produced 92.4 / 92.0 and 73.8 / 86.9. Our mAP50 of
   86.5 % is above version 2's 73.8 % precision, which fits a precision measured at a low threshold. Not confirmed.
2. **Threshold.** The worker uses its own per-class thresholds (player 0.22, a low bar that trades precision for recall).
   Version 1 has no recorded thresholds; running it at version 2's would be unfair, so compare over a threshold sweep.
3. **Test split.** Not recorded whether both versions were scored on the same 1,887 images. The status page says "two finished
   models on 1,887 adult broadcast images", which suggests yes; verify on the Roboflow pages (section 8).
4. **Class sets.** If the dropped class sits in one version's test labels and not the other's, the counts differ in kind.
5. **The ball.** 12 ball detections in 85 frames (about one frame in seven, ADR 0042 lines 144-151) is a detection rate, not
   recall: the ground truth for how often the ball is visible was never labelled. The 86.8 % ball mAP50 is on broadcast stills
   where the ball is larger than in a wide panning clip. The two ball figures cannot be set against each other.
6. **Domain.** Both Roboflow tests are adult professional broadcast frames. Neither says anything about youth kits, bibs,
   pitches, floodlights or a fixed phone camera. This is the real unknown (DPIA `dpia-video-analysis.md:309`).

Comparable now: nothing with certainty. Version 1 against version 2 on the same Roboflow test split is comparable if the owner
confirms the split and threshold. Everything else needs the measurement below.

## 5. What the code loads at run time

- The weights file is `rfdetr-small-football-v2/weights.pt`, a local path. `RfDetrDetector` takes `weights_path` or the
  environment variable `ACADEMORIX_RFDETR_WEIGHTS` (`rfdetr.py:24, 95`); `class_names_of` reads class order from the checkpoint
  (`rfdetr.py:64-82`). The detector's `version = "1"` (`rfdetr.py:87`) is a code constant, not the model version, and the result
  records only `rf-detr-small` (`real.py:296`), so a result does not say which weights produced it.
- Local worker: `tests/test_e2e_rfdetr.py:27` honours the same environment variable. The backend's local runner has the path
  fixed at `services/coaching/video-analysis/runner.ts:52`.
- Cloud: the job definition carries `WEIGHTS_KEY` and `WEIGHTS_SHA256` (`infra/video-analysis/src/config.ts:62-68, 121-122`,
  `worker-stack.ts:219-220`); `batch.py:299-306` refuses a file whose SHA-256 differs. The runbook says a new model is deployed
  by uploading under a new key and passing `-c weightsKey=<key> -c weightsSha256=<digest>` (`docs/runbooks/video-worker.md:218-219`).
- So a switch is a path and a digest, no code change. For the comparison, run the worker directly (README lines 119-125 show the
  command with a job spec) once per weights file with the environment variable, and pass `classThresholds` in the job spec
  (`main.py:107`; the backend does not set it). Risk: if version 1 has a different logit layout and the checkpoint does not carry
  its class names, `class_names_of` could map classes wrongly; check the class order first.

## 6. Recommendation

**Keep v2 as the default. Do not upload any weights to any bucket (`docs/runbooks/video-worker.md` section 9 is on hold) until
both versions are measured on the same clips**, per the lead's rule of 17 Nov. Nothing is to be trained, no other weights
downloaded, nothing uploaded before the owner's go.

### Measurement protocol (proposal)

1. **Step 0, no footage, no spend (about half a day).** The owner opens both Roboflow version pages and records: split sizes,
   the confidence threshold behind each precision/recall figure, per-class figures, the classes and their counts, the
   augmentation and epochs, and the dropped-class answer (section 8).
2. **Step 1, the same clips, local only.** The 17-second CC BY-SA adult sample (ADR 0042 line 133), plus 5 to 8 more adult clips
   whose licence permits it (public domain or Creative Commons, with a licence note beside each). Mix wide broadcast, a
   fixed high camera and a close-up. When counsel and the privacy assessment allow, 8 to 10 consented academy clips of 60 to
   90 seconds (fixed phone and fixed pitch camera; day and floodlight; bibs and numbered kits). Academy footage stays on the
   machine and never goes to Roboflow (ADR 0042 lines 109-111; DPIA line 425).
3. **Labelling.** Pick 300 to 400 frames (1 per second from the clips, about 30 seconds of footage per clip) and label every player,
   goalkeeper, referee, and the ball "visible / hidden", with a person-track id for 10 continuous seconds per clip. In-house
   labelling on a local tool, one labeller plus a second pass on 10 % to check agreement; no outside marketplace
   (research plan lines 293-298). Labels hold no names.
4. **What to count**, for each model at its own thresholds and across a sweep (the sweep keeps it fair): per-class precision and
   recall at IoU 0.5; false boxes per frame and how many become tracks kept over one second (phantom tracks per clip); tracks
   per person (baseline 1.86); the share of frames with a visible ball where the ball is found; shirt-number reads that match
   the label per labelled track; and, on academy clips, coach corrections per match (unlinks plus manual links) in the review
   screen.
5. **Effort (estimate).** Roboflow page checks 0.5 day; clip selection and licence notes 1 day; labelling 2 to 3 days for one
   person; running both models locally about 1.2 to 1.7 s per video second on the Mac (ADR 0042 line 142), so 15 minutes of
   video takes under an hour per model; scoring script and report 1 to 1.5 days. About 5 to 6 working days, 7 to 8 elapsed.
6. **Cost (estimate, no spend now).** Staff time only; no cloud GPU, no Roboflow plan change, no labelling vendor.

### Decision rule (proposal, the owner may change the numbers)

Judge on the product's bar, not on the two Roboflow figures. The research plan wants player precision and recall of at least 95 %
and ball recall of at least 80 % before coaches see numbers (`video-phase-research-2026-11-12.md:325-326`).
- **Reverse to v1** if, at a shared threshold, v1 has player recall within 2 points of v2 and player precision at least 5 points
  higher, with ball visible-rate not more than 5 points lower, fewer phantom tracks and no more tracks per person.
- **Keep v2** if v2's player recall is at least 3 points higher, or the two are within 2 points on everything.
- **Train a v3** (only on the owner's go, own GPUs in me-central-1, consented academy footage, never Roboflow) if neither
  reaches about 90 % player precision and recall, or the ball visible-rate stays below about 50 %, on academy footage. Both
  Roboflow models know only adult broadcast frames, so this is the likely outcome for the ball and for youth kits.

### What must not happen before the owner's go

No training or fine-tuning; no download of other weights (including version 1) by an agent; no upload of weights to S3 or
anywhere; no academy or children's footage to Roboflow or any third party; no change of the default; no Roboflow call.

## 7. The two Roboflow checks already on the owner's checklist (`OWNER-CHECKLIST.md:503-510`)

- **Dataset licence** (project Overview, "License"; Universe copies show CC BY 4.0, needing a credit; the frames reportedly come
  from the DFL Bundesliga Data Shootout, ADR 0042 lines 113-121). For this question it settles whether either version, or a v3
  built on the same data, may be used in a paid product at all, and which credit line is owed. It does not say which is better.
- **The dropped class** (Classes, 4,610 boxes: were they real players?). It could explain the gap: dropped player boxes lower
  recall in training, and unlabelled real players in the test split lower precision. It also says whether a retrain with them
  relabelled as "player" (the checklist's own suggestion) would be the v3. It does not replace the same-clips measurement.

## 8. What I could not establish

- Why version 2 was chosen, by whom, and whether version 1 was ever run in the pipeline. Look up: the owner (who exported the
  weights on or before 12 Nov); the Roboflow workspace `figentras-workspace`, project `football-players-detection-3zvbc-amqln`,
  versions 1 and 2, with their dates.
- Whether "v2" in the weights name is Roboflow version 2 of the dataset or of the training run (the training name contains "-2-").
- The confidence threshold, test split and per-class figures behind 92.4 / 92.0 and 73.8 / 86.9; the source and threshold of
  the 86.5 % mAP50 (not stated which version).
- Version 1's classes, mAP, thresholds, dataset version and whether it also has the dropped class; the training length and
  augmentation of either (Roboflow version pages).
- Where the thresholds 0.33 / 0.62 / 0.22 / 0.60 came from (no commit says).
- Whether the status page's figures are right: they are not in the repository; the Roboflow connector could not be checked.
- The weights are not on this build box (`~/.cache/academorix` does not exist here), so I could not read the checkpoint's own
  arguments (class names, epochs, resolution) or confirm the SHA-256.
- Anything about academy or youth footage: none has been measured by anyone.
