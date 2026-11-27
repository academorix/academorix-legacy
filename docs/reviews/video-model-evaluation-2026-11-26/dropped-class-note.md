# The dropped 4,610-box class: note (DRAFT)

Status: **DRAFT.** Prepared on 26 Nov 2026 for ACA-850 (backlog row V18). Nothing was downloaded,
opened on Roboflow, trained or uploaded for it. Every claim names its source; "not recorded" means
the repository does not say.

## What the class is

The dataset behind the weights is a fork of the Roboflow Universe project
`roboflow-jvuqo/football-players-detection-3zvbc` (adult broadcast frames, reportedly from the DFL
Bundesliga Data Shootout; ADR 0042 lines 113-121). When the owner exported it for training, one class
was dropped: a class named like Roboflow's export notice ("This dataset was exported...") holding
**4,610 boxes** (ADR 0042 line 122; `docs/plans/video-model-finding-2026-11-17.md` section 3).

## What we know

1. **It carries no signal in the v2 weights.** The checkpoint has five class logits: id 0 plus ball,
   goalkeeper, player, referee (ids 1-4). Over 17 frames of the licensed sample at a 0.01 threshold,
   id 0 produced no detection at all, while players gave 1,371 candidates (ADR 0042 lines 126-131).
   The class was removed before training.
2. **The pipeline ignores it either way.** `class_names_of` names id 0 `_dataset` and `_class` maps
   it to no class (`workers/video-analysis/worker/detectors/rfdetr.py`), so even a stray id 0 box
   would never become a player, a track or a number.
3. **The name looks like an artefact, not a real class.** A Roboflow export carries a superclass at
   id 0 (the code's own reading, `class_names_of`); a class named after an export notice is not
   something a labeller would choose. Our inference (not verified): in the forked project some boxes
   ended up under that artefact class instead of a real one.

## What we do not know

- What those 4,610 boxes show. The annotations were never opened (the Roboflow connector was
  unreachable on 13 Nov and no local export exists; ADR 0042 line 124). Only the owner can look:
  Roboflow, the project, Classes, that class, view its images.
- Whether v1 was trained with or without them, and whether the test split keeps them. Not recorded.

## Why it matters

The most likely reading (a hypothesis, not a record) is that they are real people, mostly players,
mislabelled with the root class. If so:

- **Training**: v2 learned without 4,610 player examples (about 2.4 per image over 1,887 images),
  which lowers player recall.
- **Scoring**: if the test split dropped them too, real players the model correctly finds are counted
  as false positives, which lowers measured precision. This could explain part of the gap between v1
  (precision 92.4, recall 92.0) and v2 (73.8, 86.9) on the supplier's own test, if only one of the two
  versions dropped the class.
- **Licence**: none. Dropping a class is a change to the dataset; CC BY 4.0 allows it with the credit
  line (licence dossier, ACA-868).

If they are junk (empty boxes, watermarks, crowd), dropping them was right and changes nothing.

## How the harness settles it

`workers/video-analysis/worker/evaluation/` (ACA-850):

1. Import the supplier export with `compare --coco`: the report lists every category that is not one
   of the four classes under "boxes not scored", with its count, so the 4,610 (or the test split's
   share of them) shows up without anyone reading a label by hand.
2. Score both models twice: as exported, and with `--remap "<class name>=player"`. If both models'
   player precision rises clearly with the remap, the boxes are players the models find, and the
   supplier's precision figures understate both models. If nothing changes, they are not players.
3. Either way the default is decided on consented academy clips, not on the supplier's figures
   (README of this pack, "The verdict is conservative").

## Recommendation

- Do not retrain on the forked dataset to "recover" the class before the evaluation: the decision on
  a v3 follows the evaluation, on consented academy footage, never on Roboflow (DPIA section 8).
- When the owner opens the class on Roboflow, record in ADR 0042 what the boxes show (one sentence,
  no images) and which versions dropped it.
