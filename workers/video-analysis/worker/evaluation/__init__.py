"""Detector evaluation harness (ACA-850, backlog row V18).

Compares two sets of detector weights (v1 and v2 of the owner's RF-DETR Small fine-tune) on the
same labelled frames: the supplier's own test set (a COCO export) and consented academy clips
labelled on the analysis machine. It reports, per model:

- per-class precision and recall at IoU 0.5, at the model's operating thresholds and over a sweep;
- ID switches, tracks per person and phantom tracks (tracks that never match a labelled person);
- shirt-number accuracy per labelled track.

Scoring (``sets``, ``scoring``, ``compare``) is plain Python: no numpy, no model, no video, so it
runs in CI and on any laptop. ``predict`` (opt-in) runs the real detector over local frames to
make the prediction files; it needs the local ML venv and the weights, as the e2e test does.

What never happens here: a frame, crop or image written out, a face looked at, a name or an athlete
id in a label or prediction file. Labels hold boxes, classes, track numbers and shirt numbers only.
"""

from __future__ import annotations

EVAL_SET_VERSION = "1"
PREDICTIONS_VERSION = "1"
