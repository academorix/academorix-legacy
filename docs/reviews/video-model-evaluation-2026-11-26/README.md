# Video detector evaluation: v1 against v2 (DRAFT pack)

> **Superseded in part (27 Nov 2026, ADR 0073 and the CTO's phase-2 ruling).** v1 and v2 are not
> shipped, and the generic RF-DETR Small COCO weights are the default. Evaluation runs in GCP
> me-central1 (Doha) only, never on an analysis machine, and **never on academy clips** until that
> evaluation has its own consent purpose and DPIA row: the code refuses them (`footage_gate.py`), and
> `predict.py` now needs `--source`. The commands below that name an academy clip no longer run.
> The design that replaces them: `docs/plans/video-eval-doha-2026-11-27.md`.

Status: **DRAFT. Nothing here is sent anywhere, downloaded, trained, uploaded or switched on.**
Prepared on 26 Nov 2026 for ACA-850 (backlog row V18, Audit A Vision) on the CTO's instruction of
26 Nov ("apply all recommendations"). It replaces the owner wait in
`docs/plans/video-model-finding-2026-11-17.md` with the decision below.

## The decision

1. Build an evaluation harness in `workers/video-analysis` that compares v1 and v2 of the owner's
   RF-DETR Small fine-tune on the supplier's test set and on consented academy clips: per-class
   precision and recall, ID switches, shirt-number accuracy. **Built** (`worker/evaluation/`).
2. Write a note on the dropped 4,610-box class of the dataset export. **Written**
   (`dropped-class-note.md`).
3. Write a one-page request to Oryx for consented footage. **Written, not sent**
   (`oryx-footage-request.md`).
4. **Interim: v1 stays the default.** See "What is left" for what this means in practice.

## Files in this pack

| File | For | What it is |
| --- | --- | --- |
| `README.md` | the CTO, the reviewer | this page: the decision, the harness, how to run it, what is left |
| `dropped-class-note.md` | the CTO, counsel (dataset licence context) | what is known about the 4,610 boxes, what it would change, how the harness settles it |
| `oryx-footage-request.md` | Oryx's owner / head coach, once the prerequisites are met | one page asking for consented clips, what we do and never do with them |

Source records (where this pack and a source differ, the source is the record):
`docs/plans/video-model-finding-2026-11-17.md`, `docs/adr/0042-object-detector-licence.md`,
`docs/policies/third-party-models.md`, `docs/policies/dpia-video-analysis.md` (sections 6, 8 and
decision 9: footage in the evaluation set only with a separate, explicit opt-in per child),
`docs/reviews/video-consent-counsel-2026-11-26/README.md` (ACA-871) and
`docs/reviews/video-model-licences-2026-11-26/README.md` (ACA-868).

## The harness (`workers/video-analysis/worker/evaluation/`)

| Module | Needs | Does |
| --- | --- | --- |
| `sets.py` | stdlib | Label file (`EvalSet`) and prediction file (`Predictions`) formats; COCO import of the supplier test set (`from_coco`), which counts every category that is not one of the four classes (`unmapped`) and can remap one (`--remap "<name>=player"`); refuses any name, athlete id, face or image field |
| `scoring.py` | stdlib | Per-class precision / recall at IoU 0.5 (plus a merged "person" row), at the operating thresholds and over a 0.1 to 0.9 sweep with best F1; ID switches, tracks per person, phantom tracks, shirt-number accuracy and read precision |
| `compare.py` | stdlib | CLI: sets + predictions per model → JSON report, Markdown table and an advisory verdict |
| `predict.py` | local ML venv + weights | Opt-in: runs one weights file over a local clip (detector, ByteTrack and PaddleOCR with the worker's own settings) or a folder of supplier images, and writes a prediction file |

Tests: `workers/video-analysis/tests/test_evaluation.py` (hand-made labels, no model, no video).

**The verdict is conservative.** v1 stays the default unless, pooled over the consented clips at each
model's operating thresholds, v2 has person recall at least 3 points higher, person precision at
most 2 points lower, ball recall at most 5 points lower, and no more ID switches or phantom tracks.
The supplier test set alone never moves the default (both supplier figures are adult broadcast
frames). The report also flags whether the chosen model meets the product bar (person precision and
recall 95 %, ball recall 80 %) and whether a v3 should be considered (person below 90 % or ball
below 50 %). The verdict is advice to a person; nothing in the harness changes a default.

### How to run it (analysis machine only)

```bash
cd workers/video-analysis
# 1. The supplier test set: Roboflow export "COCO JSON", test split, kept outside the repository.
#    Each model over its images (frames keyed by file name):
~/.cache/academorix/video-venv/bin/python -m worker.evaluation.predict --model v1 \
  --weights <v1 weights.pt> --images <export>/test --set-id supplier --out <eval>/v1-supplier.json
~/.cache/academorix/video-venv/bin/python -m worker.evaluation.predict --model v2 \
  --weights ~/.cache/academorix/video-models/rfdetr-small-football-v2/weights.pt \
  --images <export>/test --set-id supplier --out <eval>/v2-supplier.json
# 2. A consented clip, labelled at 1 frame a second (frame index = second), tracks and shirts labelled:
~/.cache/academorix/video-venv/bin/python -m worker.evaluation.predict --model v1 --weights <v1> \
  --video <eval>/oryx-clip-1.mp4 --fps 1 --set-id oryx-clip-1 --out <eval>/v1-oryx-1.json
#    (and the same for v2)
# 3. Compare (plain Python, no ML needed):
python -m worker.evaluation.compare \
  --coco supplier=<export>/test/_annotations.coco.json \
  --set oryx-clip-1=<eval>/oryx-clip-1.labels.json \
  --pred v1:supplier=<eval>/v1-supplier.json --pred v2:supplier=<eval>/v2-supplier.json \
  --pred v1:oryx-clip-1=<eval>/v1-oryx-1.json --pred v2:oryx-clip-1=<eval>/v2-oryx-1.json \
  --out <eval>/report.json --markdown <eval>/report.md
```

`<eval>` is a folder on the analysis machine outside every git repository. Consented clips, label
files and prediction files never go into the repository, a ticket, a chat or a model provider; only
the Markdown report (numbers only) may be attached to the decision. Delete the clips and labels when
the evaluation ends (see the Oryx request for the promised dates).

**Labels.** One label file per clip in the `EvalSet` format (`sets.py` docstring): a box, the class,
a track number and, where the shirt shows one, the shirt number. No names, no athlete ids. Label
every player, goalkeeper, referee and the visible ball on each sampled frame; a second person checks
10 % of frames. Label in a local tool; no outside labelling service (DPIA section 8).

**Fairness.** v1 has no recorded thresholds. Run both with the same `--floor` (0.05) so the sweep is
fair; if v1 needs its own operating thresholds, pass `--thresholds v1=<json>` to `compare` and
`--thresholds` to `predict`. Check v1's class order first (`class_names_of` in
`worker/detectors/rfdetr.py`): a different logit layout would map classes wrongly.

## What is left (not in this pack's lanes)

- **Making v1 the default in practice.** The code holds no "default model": the weights are a local
  path (`ACADEMORIX_RFDETR_WEIGHTS`; the backend's local runner fixes
  `rfdetr-small-football-v2/weights.pt` in `services/coaching/video-analysis/runner.ts`) and, in the
  cloud, a key and SHA-256 (`infra/video-analysis/src/config.ts`). Today that path names v2. Making v1
  the default needs the v1 weights file from the owner (agents never download it), its SHA-256 in the
  model register (`docs/policies/third-party-models.md`), and a change to `runner.ts` (services lane).
  Until then no weights go to the cloud (runbook section 9 stays on hold), so no cloud job runs v2.
- **Running the evaluation**: needs the v1 weights, the supplier's test-split export (Roboflow, owner),
  and consented clips (Oryx request, after counsel's read of the consent text, ACA-871, and the
  separate per-child evaluation opt-in in DPIA decision 9).
- **Recording the result** in ADR 0042 and the model register, and the decision under its rule.
