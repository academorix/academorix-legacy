# Upload steps: footage to the analysis machine, the run, the deletion (DRAFT)

Status: **DRAFT, for the Academorix operator.** For ACA-874. The footage goes to one analysis
machine and stays there until it is deleted. It is never uploaded to the app, the backend, a
storage bucket, a cloud drive, Roboflow, an AI provider, a ticket or a chat.

## 0. Before the match

- The analysis machine: one Academorix laptop or workstation with full-disk encryption on, a
  screen lock, the local ML venv (`~/.cache/academorix/video-venv`, README "Real pipeline on this
  machine") and the weights file under `~/.cache/academorix/video-models/` (from the owner; agents
  never download it). Cloud sync and backup are **off** for the evaluation folder.
- Make the folder outside every git repository: `mkdir -m 700 ~/academorix-eval/oryx-dry-run`
  (below: `<eval>`). Nothing in it is ever committed.
- Two named people may open it: [name], [name]. Write their names in the consent form.
- Check the consent count with Oryx: the number of box A yes answers, and which shirt or bib numbers
  they wear. Keep only the count and the numbers, not the forms (Oryx keeps the forms).

## 1. Transfer (once, the same day)

In order of preference:

1. **In person:** the operator copies the file from the camera or phone to the analysis machine by
   cable or card reader at Oryx.
2. **An encrypted USB drive** handed over in person, wiped after the copy.
3. Only if neither is possible: a one-time, end-to-end encrypted transfer agreed in writing with
   Oryx's owner, the link sent separately from the password, expiring within 24 hours. Never email,
   a messaging app, a group chat or a shared drive.

Then:

```bash
cd <eval>
shasum -a 256 match.mp4 > match.sha256       # proof the copy is whole; the hash names no one
ffprobe -v error -show_entries format=duration -of csv=p=0 match.mp4
```

Ask Oryx to delete the original from the camera or phone, including "recently deleted", and to
confirm by message (the message says "deleted", nothing else).

## 2. The job file

Write `<eval>/match.job.json` (numbers only; `videoPath` is added by the script):

```json
{
  "jobId": "oryx-dry-run-1",
  "objectKey": "local/oryx-dry-run-1",
  "analysisFps": 5,
  "pitch": { "lengthM": 60, "widthM": 40 },
  "detector": "rf-detr",
  "squadNumbers": [2, 4, 5, 7, 9, 11, 14],
  "ourSide": "home"
}
```

Fill the pitch size from the coach's sheet, `squadNumbers` with the numbers one team wore, and add
`"calibration": {"points": [...]}` with four to twelve landmarks marked on the empty-pitch frames
(corners, halfway line: `u` / `v` as shares of the frame, `xM` / `yM` in metres). Without a
calibration, leave the field out: the run still
measures GPU time, and every confidence is halved.

## 3. The run (records GPU seconds per video hour)

```bash
cd ~/<repo>/workers/video-analysis
~/.cache/academorix/video-venv/bin/python -m worker.evaluation.gpu_cost run \
  --job <eval>/match.job.json --video <eval>/match.mp4 --label oryx-match-1 \
  --weights ~/.cache/academorix/video-models/<weights>/weights.pt --weights-tag v2 \
  --out <eval>/gpu-cost.jsonl
python -m worker.evaluation.gpu_cost summary --records <eval>/gpu-cost.jsonl --markdown <eval>/gpu-cost.md
```

- Run on the GPU the cloud will use if possible (the cloud plan names the instance type); record
  any other GPU too, since the summary groups by device. A CPU run is not counted.
- For the full-match figure, run the whole match once; for a quick check, a 10-minute cut is fine
  (label it `oryx-cut-10m`). Do not run the same video twice under the same label.
- To keep the pipeline's own numbers for the template (tracks, shirt reads), also run
  `python -m worker.main --job <eval>/match.job.json --out <eval>/result.json --report <eval>/report.json`
  with `videoPath` set in a copy of the job file. `result.json` holds track numbers, positions and
  shirt numbers only; it stays in `<eval>` and is deleted with the footage.

## 4. The coach's confirmation

With the Oryx coach at the analysis machine (filming guidance section 5): for each track in
`result.json` with `shirtNumber: null`, play a few seconds and note the number or position the coach
gives, in a local text file (`<eval>/confirm.txt`: track id, number or "unknown"). Time the session.
Count confirmed and unknown tracks into the results template.

## 5. What leaves the machine

Only the filled `results-template.md` and `gpu-cost.md`. Read them once more before they go: no
names, no file paths, no picture, no screenshot.

## 6. Deletion (by day 30 at the latest)

```bash
rm -P <eval>/* 2>/dev/null || shred -u <eval>/*   # macOS / Linux
rmdir <eval>
```

Empty the trash, check no copy is left elsewhere (Downloads, the USB drive, the camera import
folder), and send Oryx's owner a written confirmation: the date, "the dry-run video and everything
made from it are deleted", and the two names. If a guardian withdraws before then, delete within two
working days and rerun the summary without that run.
