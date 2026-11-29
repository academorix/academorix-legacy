# Video analysis dry run with Oryx: one real match (DRAFT pack)

Status: **DRAFT. Nothing here is sent, filmed, uploaded, downloaded or switched on.** Prepared on
26 Nov 2026 for ACA-874 (backlog row V27, Audit A Vision) on the CTO's instruction of 26 Nov
("apply all recommendations"). This decision replaces the owner wait in the original row.

## The decision

Prepare a dry-run pack for Oryx: a consent form, filming guidance (including what to do when the
kits have no shirt numbers, and the coach-confirm fallback), upload steps, a worker script that
records GPU seconds per video hour, and a results template. **The footage stays on the analysis
machine.** It never goes into the app, a cloud, a model provider, a ticket or a chat.

What the dry run answers, and nothing more:

1. Does the real pipeline (`workers/video-analysis/worker/real.py`: RF-DETR Small, ByteTrack,
   PaddleOCR, the venue calibration) work end to end on one real academy match?
2. How many players can it number by itself when many academy kits carry no shirt numbers, and how
   much work is the coach's confirmation when it cannot?
3. The first measured **GPU seconds per video hour**, against the planning figure of 5,400
   (1.5 GPU seconds per video second, `docs/plans/video-phase-research-2026-11-12.md` section 7).

It is not the v1 / v2 detector evaluation (ACA-850, `../video-model-evaluation-2026-11-26/`). The
two can share footage only if the consent form's evaluation box is ticked (see the form).

## Files in this pack

| File | For | What it is |
| --- | --- | --- |
| `README.md` | the CTO, the reviewer | this page: the decision, the order of work, what is left |
| `consent-form.md` | Oryx, each guardian (and adult player), counsel | the opt-in form for this one dry run, per child |
| `filming-guidance.md` | Oryx's coach and whoever films | camera, match set-up, no-number kits, bibs and the coach-confirm fallback |
| `upload-steps.md` | the Academorix operator on the analysis machine | how the footage reaches the machine, the run, and the deletion |
| `results-template.md` | the CTO; the decision record | what is written down afterwards: numbers only |

The worker script: `workers/video-analysis/worker/evaluation/gpu_cost.py` (tests:
`workers/video-analysis/tests/test_gpu_cost.py`). `run` times one job the way the Batch entrypoint
does (`worker/batch.py`: wall clock, rounded up, model load included) and appends a numbers-only
record; `summary` pools the runs into GPU seconds per video hour, by device, and writes the table
the results template takes. A run on a CPU is kept but never counted as a GPU measurement.

Source records (where this pack and a source differ, the source is the record):
`docs/policies/dpia-video-analysis.md` (DRAFT; sections 6 and 8, decision 4 no audio, decision 9
footage in an evaluation set only with a separate opt-in per child, decision 10 no training),
`docs/policies/ai-consent-texts.md` B12 (the guardian video text sent to counsel, ACA-871),
`docs/adr/0041-video-analysis-pipeline.md`, `docs/adr/0042-object-detector-licence.md`,
`../video-consent-counsel-2026-11-26/README.md`, `../video-model-evaluation-2026-11-26/`.

## Order of work

1. **Counsel reads `consent-form.md`** together with B12 (ACA-871). Nothing goes to Oryx before.
2. Translate the approved form into Arabic and Russian (a translator, then counsel's check of the
   Arabic); guardians get the form in their language.
3. Oryx's owner agrees the date, the match and the transfer route (`upload-steps.md` step 1).
4. Oryx collects the forms. The coach plans the match from the yes list (`filming-guidance.md`).
5. The match is filmed, copied once to the analysis machine, and deleted from the camera and phone.
6. The operator runs the pipeline with `gpu_cost run`, the coach confirms unnumbered players on the
   analysis machine, the operator fills `results-template.md`.
7. Footage, job file and outputs are deleted within 30 days; Oryx gets the written confirmation.

## Rules that hold throughout

- **No face recognition, no names.** Identity is a shirt or bib number plus the coach's
  confirmation. The job spec carries numbers only (`squadNumbers`); no record names a child.
- **No sound.** The pipeline decodes pictures only; the camera's sound is not listened to.
- **No training.** The footage trains nothing (DPIA decision 10).
- **Only children with a yes in frame.** No answer means no. Anyone without a yes is kept out of
  the picture by how the match is set up (`filming-guidance.md`), not blurred afterwards.
- **One machine, two named people, 30 days.** Copied once, never synced, never backed up to a cloud.
- **Only numbers leave the machine:** the filled results template and `gpu-cost.md`.

## What is left (not in this pack's lanes)

- Counsel's read of the form and B12; the translations; the owner's or CTO's go to send the form.
- Running the dry run itself (people at Oryx, the analysis machine, the weights file the owner
  holds). Agents never film, download weights or handle the footage.
- Recording the measured figure in the cost model (`docs/plans/video-phase-research-2026-11-12.md`
  section 7) and in the credits pricing, once measured. If the pooled figure differs from 5,400 by
  more than a quarter, the video allowance and pack prices are re-checked before any academy pays.
- If the coach-confirm fallback turns out to be the normal path (most players unnumbered), a product
  follow-up for the coach's confirmation screen: bulk confirm by bib colour and position.
