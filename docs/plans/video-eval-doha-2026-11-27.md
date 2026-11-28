# Detector evaluation in Doha (GCP me-central1): design

- Status: **DESIGN.** Nothing here is deployed, applied, scheduled or pointed at a real bucket. No
  footage of anyone is used to build or test it: the tests run on hand-made labels and a few bytes
  standing in for a clip.
- Date: 2026-11-27. Linear: ACA-850 (detector and evaluation). Related: ACA-847 (CPU job), ACA-841 /
  ACA-891 (Doha video store), ACA-866 (video DPIA), ACA-871 (B12 wording).
- Builds on: [ADR 0073](../adr/0073-video-analysis-cpu-doha.md) (CPU in Doha, generic weights, v3
  later under its own consent and DPIA row), the CTO's phase-2 ruling of 27 Nov 2026, the phase-1
  assessment (section 3, "In-region evaluation"), the gcp-vision infrastructure root on
  `feat/vision-gcp-infra-2026-11-27` (`infra/gcp-vision`, its runbook `docs/runbooks/gcp-vision.md`).
- Code: `workers/video-analysis/worker/evaluation/` (`footage_gate.py`, `doha_job.py`,
  `family_bar.py`, with `sets.py`, `scoring.py`, `compare.py` and `predict.py` reused). Tests:
  `workers/video-analysis/tests/test_eval_doha.py`.

## 1. What it answers

How well does a detector find players, goalkeepers, referees and the ball, keep one track per
person, and read shirt numbers, on footage like ours, measured where children's footage is allowed
to be: GCP me-central1 (Doha), and nowhere else.

**What is compared.** The generic RF-DETR Small COCO weights (`rfdetr-small-coco`, Apache-2.0, the
shipped default) are the **baseline** of every run and are listed first. A later v3, trained on
footage we hold the rights to, is the **candidate**, compared with the baseline on exactly the same
clips, frames and labels (the job predicts every model on every clip; a test pins it). The candidate
list (`IN_REGION_CANDIDATES` in `doha_job.py`) is empty today: v3 is added there, with its register
record, in its own reviewed change once its consent purpose and DPIA row exist (ADR 0073 decision 5).
The football fine-tunes are never loaded in the region: v2 is refused by name even if someone lists
it as a candidate, and v1 is not in the register (ADR 0073 decision 4).

**Reading the generic numbers.** COCO has no goalkeeper or referee class: the generic weights call
every person a `player`. Their goalkeeper and referee rows are therefore zero by construction; the
**person** row (player, goalkeeper and referee merged) is the one to compare.

## 2. Footage and consent

| Source (`--source`, label `kind`) | What it is | Read by |
| --- | --- | --- |
| `synthetic` | rendered or generated video, no real person | the in-region job, `predict.py` |
| `licensed_adult` | openly licensed adult football (the ADR 0042 clip and its kind), licence file next to it | the in-region job, `predict.py` |
| `supplier_test` | the supplier's COCO export (DFL Bundesliga frames, competition use only as far as we know) | `predict.py` on the owner's machine only; **refused in the region** |
| `consented_clip` | academy footage, which means children | **nobody: refused in every case in this phase** |

**Evaluation on academy clips needs its own consent purpose and its own DPIA row.** It is a separate
purpose from analysing a child's match for their coaches and family, so neither B12 (the guardian
video text, ACA-871) nor the `video_analysis` consent covers it. Before any academy clip is evaluated,
the owner signs:

1. **A consent kind of its own**, per child, separate and explicit (DPIA decision 9). The B9 draft in
   `docs/policies/ai-consent-texts.md` ("Help test accuracy") is the starting text; it needs the
   Doha-only sentence, counsel's read and a text version. Withdrawal deletes the child's clips and
   labels at once.
2. **A row in `docs/policies/dpia-video-analysis.md`** for the evaluation set: purpose (measuring
   accuracy, never training), lawful basis, who labels and sees frames (named labellers and a
   reviewer only), where (me-central1 only), retention (30 days in the bucket, then deleted), what
   leaves (a numbers-only report), the per-group coverage of risk 12 (ages, girls and boys, kits,
   light) and the withdrawal path.

**Until both exist, no code path reads an academy clip.** `footage_gate.check_source` refuses
`consented_clip` (and the spellings `academy_clip`, `academy`) in every case, before anything else is
checked: `predict.py` refuses it before importing the model or opening a file, the job refuses a
manifest that lists one before it reads a label or copies a clip, and label files of that kind are
refused too. There is no flag, environment variable or argument that opens it
(`ACADEMY_EVAL_CONSENT_PURPOSE` and `ACADEMY_EVAL_DPIA_ROW` are `None`, and tests pin that setting
environment variables changes nothing). Opening it is a code change, reviewed, that replaces the
refusal with a check of each clip's consent record against the new purpose; that change is not
designed further here.

No training on any of this footage (DPIA decision 10). A v3 is trained only on footage we hold the
rights to, under its own purpose and row.

## 3. Storage: the evaluation bucket

From the gcp-vision root (`enable_eval_bucket`, off in both tfvars):

- Bucket `<project>-vision-eval` in me-central1; CMEK key `vision-eval` in the `academorix-vision`
  key ring (me-central1); uniform bucket-level access; public access prevention enforced; no
  `force_destroy`.
- Versioning off and soft delete 0, so a deletion is final at once.
- Lifecycle: every object deleted `eval_retention_days` after upload (30; the variable refuses more);
  incomplete uploads aborted after a day.
- IAM policy authoritative and **empty** until the job and the labelling tool exist; their bindings
  (section 5) are added in the change that builds them.
- Owner bootstrap (not in this phase): the organisation policy that limits resource locations to
  me-central1 for the video and evaluation resources, and a VPC Service Controls perimeter around
  the project's storage.

Object layout the job reads and writes (`doha_job.py` checks every key):

```text
manifests/<run>.json       one run: models, clips, sources (written by the CTO or owner)
clips/<clip>.<ext>         a clip, at most 90 s (uploaded once, by a one-time resumable session)
licences/<clip>.txt        the licence of a licensed adult clip
labels/<clip>.json         labels: the tool's COCO export, or an EvalSet file
labels/<clip>.second.json  the second labeller's frames (about one in ten)
reports/<run>.json|.md     the numbers-only report (the only thing the job writes)
```

## 4. Labelling

- **Tool:** CVAT (MIT) or Label Studio Community (Apache-2.0), self-hosted in me-central1 (a small
  Cloud Run service or VM), reached only through Identity-Aware Proxy by named accounts: two
  labellers and one reviewer. No public ingress.
- **Downloads and exports off for people.** The tool's own export writes to `labels/` in the
  evaluation bucket through its service account (machine to machine, in the region); no person can
  download a clip, a frame or an export. Which switch does this differs per tool: it is verified on a
  synthetic clip before the tool is chosen **[unverified until then]**. A tool that can't switch
  person downloads off is not used.
- **Label schema:** the four classes (`player`, `goalkeeper`, `referee`, `ball`) and two attributes,
  the track id (`track_id`) and the shirt number (`shirt`, 0 to 99). The job refuses any other
  category or attribute (a free-text note could carry a name), and refuses names, ids, faces and
  image data anywhere (`check_no_person_fields`). Frames are labelled at 1 frame a second; the frame
  number is the second.
- **Agreement:** a second labeller labels about one frame in ten of each clip; the report gives
  per-class F1 between the two and shirt-number agreement (`family_bar.label_agreement`). Low
  agreement means the labels, not the model, cap what the run can tell.

## 5. The evaluation job (CPU Cloud Run, me-central1)

| | |
| --- | --- |
| Job | `academorix-vision-eval`, one task, no retry, task timeout 12 h |
| Shape | 8 vCPU / 32 GiB (the Cloud Run job maximum at 8 vCPU), CPU only |
| Image | the worker's CPU image (`Dockerfile.cpu`) by digest from Artifact Registry `academorix-vision` (me-central1); no weights in it |
| Command | `python -I -m worker.evaluation.doha_job --manifest manifests/<run>.json --eval-root /eval --models-root /models --workdir /tmp/eval` |
| Volumes | Cloud Storage volume mounts: the evaluation bucket at `/eval`, the models bucket read-only at `/models`; `/tmp` is in memory |
| Identity | its own service account `vision-eval-job`, no project roles |
| Grants | object viewer on the evaluation bucket; object creator on it **only under `reports/`** (an IAM condition on the object name); object viewer on the models bucket |
| Network | no egress outside the perimeter; it calls nothing outside Google's storage |
| Who starts it | a person (the CTO or the owner) through a CI `workflow_dispatch`, never the app |

What one run does (`doha_job.run`; the same code runs against a folder in the tests):

1. Read the manifest and refuse it unless: version 1; region `me-central1`; the bucket is
   `<project>-vision-eval`; 1 frame a second; the first model is `rfdetr-small-coco`; every other
   model is a named candidate (v2 never); every clip's source is `synthetic` or `licensed_adult`
   (academy footage refused first); a licensed clip names its licence file; at most 40 clips, each at
   most 90 s, with opaque ids (no names); every object key under its prefix, with no `..`.
2. Load each clip's labels (the tool's COCO export, converted inside the job, or an EvalSet file) and
   check they are that clip's, of that clip's source.
3. Check every weights file's SHA-256 against the register (`verify_digest`) before any clip is
   opened.
4. For every model and every clip: copy the clip to `/tmp/eval`, run `predict.predict_video` (the
   worker's detector, ByteTrack and PaddleOCR settings) at 1 frame a second, keep the predictions in
   memory, delete the copy (also when the step fails).
5. Score with the harness's own code: `compare` / `scoring` for detection and tracking,
   `family_bar` for the family bar and label agreement.
6. Check the report is numbers only (`assert_numbers_only`: numbers, booleans and a few short words
   such as the model key and the verdict; never a list of numbers, a path, free text or a name) and
   write `reports/<run>.json` and `reports/<run>.md`. A report is never overwritten.

## 6. Metrics

All at IoU 0.5, at each model's operating thresholds (the register's), plus a 0.1 to 0.9 sweep with
best F1 per class.

| Metric | From | Notes |
| --- | --- | --- |
| Precision and recall per class, and for "person" | `scoring.detection_counts` | the generic weights: read the person row |
| Ball recall | same | the measure behind passes and shots (ACA-855) |
| Track fragmentation | `scoring.tracking_score` | tracks per labelled person (1.0 is perfect; ADR 0042 measured 1.86), ID switches, phantom tracks |
| Shirt-number accuracy | same | correct over labelled tracks; read precision over tracks that read a number |
| The 0.7 family bar | `family_bar.family_bar` | labelled tracks whose dominant predicted track covers at least 0.7 of their frames (their numbers could reach a family once a coach confirms); shirt numbers read correctly and **wrongly** at confidence 0.7 or more, wrong ones reported on their own (ADR 0042: 3 of 39 tracks at the bar) |
| Label agreement | `family_bar.label_agreement` | F1 per class and shirt agreement between the two labellers |

Bars: the product bar (person precision and recall 95 %, ball recall 80 %) and the v3 trigger
(person below 90 % or ball recall below 50 %) from `compare.py`.

## 7. Sample size

About **20 clips of 90 seconds at 1 frame a second, about 1,800 labelled frames per model** (phase-1
report section 3d). The job refuses a clip over 90 seconds (minimisation) and more than 40 clips; the
report's `samplePlan` block says whether the run reached 20 clips and 1,500 labelled frames, and the
Markdown marks a run below that as **underpowered: no default moves on it**. CPU time is hours, not
days **[estimate]**: about 1,800 detector passes per model plus a shirt read about once a second per
track. Once academy clips are allowed, the set also has to cover the groups of DPIA risk 12 (ages,
girls and boys, kits, light); synthetic and adult footage can't stand in for youth football, which
is why no default moves on them (section 9).

## 8. What never leaves

Frames, crops, clips, label files and prediction files never leave the job or the bucket: no
download, no export, no ticket, chat, laptop, build box or model provider. The only output is the
report, numbers only, checked before it is written. A person copies the Markdown numbers into the
ACA-850 decision; the bucket deletes everything, the report included, 30 days after upload.

## 9. How a result is used

The verdict stays advisory and conservative (`compare.verdict`, called with the generic weights as
the default): a candidate replaces the default only when, pooled over **consented academy clips**,
its person recall is at least 3 points higher, its person precision at most 2 points lower, its ball
recall at most 5 points lower, and it has no more ID switches or phantom tracks. Synthetic and
licensed adult clips never move the default, so **in this phase every run ends "keep"**: it gives
numbers, a sample check and the speed of each model, not a switch. Changing the default stays a
person's one-line change of the weights record plus this evaluation (ADR 0073 decision 3).

## 10. Tests (`tests/test_eval_doha.py`, synthetic only)

- The footage gate: academy footage refused in every spelling, in and out of the region, with
  environment variables set, and before `predict.py` imports a model or opens a file; supplier
  frames refused in the region; the gate has no bypass argument.
- The manifest: region, bucket, frame rate, run id, baseline first, duplicates, unknown and
  never-shipped weights, candidates, clip length, object keys, person fields, licence files; an
  academy clip is refused before any other check.
- Labels from the tool: frame numbers, classes, track and shirt attributes, refusals of other
  attributes and person fields; labels must be the clip's own.
- The family bar (coverage, correct and wrong reads at the bar, a read without confidence never
  hidden) and label agreement; the bar equals the worker's `FAMILY_CONFIDENCE`.
- The job end to end on a folder: every model on every clip, weights checked first, only the two
  report objects written, no copy left behind (also on failure), the report numbers only, never
  overwritten, and an academy manifest refused before a clip is touched.
- `real_verifier` refuses a file whose SHA-256 is not the register's.

## 11. Not in this phase, and the steps after it

Not in this phase: any apply (bucket, labelling tool, job, service account, IAM binding,
organisation policy, perimeter), any academy or children's footage, any production switch, any v3
training.

In order, each its own change:

1. Owner bootstrap of the gcp-vision root and `enable_eval_bucket` through CI.
2. The evaluation job and its bindings (section 5) in `infra/gcp-vision`, its CI workflow, and the
   labelling tool behind IAP, with the export switch verified on a synthetic clip.
3. A first run on synthetic and licensed adult clips only: numbers for the generic weights, and the
   CPU time per frame.
4. Owner and counsel: the evaluation consent kind and the DPIA row (section 2). Only after both, the
   reviewed code change that opens the gate for clips with that consent.
5. A v3 record as a candidate, under its own purpose and row, compared with the generic weights on
   the same set.
