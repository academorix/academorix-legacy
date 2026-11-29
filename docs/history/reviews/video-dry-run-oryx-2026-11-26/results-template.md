# Results: video analysis dry run at Oryx (TEMPLATE)

Status: **TEMPLATE, empty.** For ACA-874. Filled by the operator on the analysis machine after the
run; numbers and labels only. No names, no file paths, no picture or screenshot. Once filled it may
be attached to the decision record and copied into the cost model.

## 1. The run

| Item | Value |
| --- | --- |
| Date of the match | [date] |
| Match set-up | [Oryx-only match / training game], [players per side], [minutes] |
| Players in frame with a box A yes | [n] (must equal everyone in frame) |
| Consent box B (evaluation reuse) yes | [n] |
| Camera | [phone / camera], [height m], [fixed / held], [resolution], [fps] |
| Light | [daylight / floodlights] |
| Pitch size | [length x width m] |
| Calibration | [yes, n landmarks / no] |
| Weights | [v1 / v2] (tag only) |
| Pipeline version | [`worker/__init__.py` version] |
| Analysis machine GPU | [model], driver [version] |

## 2. GPU seconds per video hour

Paste `gpu-cost.md` (from `python -m worker.evaluation.gpu_cost summary`) here.

[paste]

Reading it:

- Planning figure: **5,400 GPU seconds per video hour** (1.5 per video second).
- Pooled figure measured: [n] = [x] times the plan.
- If the pooled figure is more than 25 % away from 5,400, flag it for the cost model and the video
  allowance before any academy pays (README "What is left").
- Was this the cloud's GPU? [yes / no: which one and why]

## 3. Did it work end to end

| Check | Result |
| --- | --- |
| Pipeline finished without error | [yes / no: error code] |
| Tracks kept (players, goalkeepers, referee) | [n] (`report.json` tracking.tracksKept) |
| Tracks per person (1.0 is ideal) | [n] |
| Median people per frame / people on the pitch | [n] / [n] |
| Teams told apart correctly (spot check of 20 tracks) | [n of 20] |

## 4. Shirt numbers and the coach-confirm fallback

| Item | Team A | Team B |
| --- | --- | --- |
| Kit | [numbered kit / numbered bibs / no numbers] | [...] |
| Players | [n] | [n] |
| Numbered by the program (correct) | [n] | [n] |
| Numbered by the program (wrong) | [n] | [n] |
| Left unnumbered, confirmed by the coach | [n] | [n] |
| Left unknown after the coach looked | [n] | [n] |

- Time the coach needed to confirm: [minutes] for [n] tracks.
- What made numbers unreadable: [distance / angle / bib folds / no number / light].
- Is the coach's confirmation the normal path for a club like this? [yes / no], and what would make
  the in-app confirmation screen quick enough: [notes].

## 5. Privacy checks

- [ ] Only players with a box A yes were in frame; no opponent club, no spectators on the far side.
- [ ] The original deleted from the camera or phone on [date], confirmed by Oryx.
- [ ] Footage, job file, result, report and confirmation notes deleted on [date] (day [n] of 30).
- [ ] Written deletion confirmation sent to Oryx's owner on [date].
- [ ] Withdrawals before deletion: [n]; handled within two working days: [yes / n/a].
- [ ] This page names no person and holds no path, picture or screenshot.

## 6. Decision notes

[What this run tells us: is the pipeline ready for a second academy, what to change in the
filming guidance, the measured cost against the plan.]

Filled by [operator role] on [date]; checked by [second person role].
