---
title: What a report states
description: "What every report, hand-over and ticket note contains and leaves out: times from the clock, facts from commands, unknown where unknown."
always: false
applies_to: []
manual: true
---

<!-- layer: company (Figentra). Product-neutral. Moves to the private @figentra registry package. -->

# What a report states

1. **Times** are copied from `date` at the moment of writing, with the zone. Never from memory, never "yesterday evening".
2. **Facts** come from a command or a file read in this session; say which (`git rev-parse`, a count, a path). A number is a number with its source; an estimate says it is an estimate and how it was made.
3. **Unknown** is written `unknown`. A label, an id, a decision number, an account or an owner choice that cannot be read is asked for through the report, never guessed.
4. **What was done, what was not run and why**, in that order. A test that was not run is listed as not run. A step skipped is said to be skipped.
5. **Tips**: every branch is named with its full or short tip and whether it is pushed; every ticket with its set and order.
6. **Waiting items** say who they wait for and the action that unblocks them, in one line each (`BLOCKED`, `PENDING`, `DONE`).
7. **Owed to another lane** goes in its own section; a lane does not widen its scope.
8. **Left out**: secret values and personal data; whatever the owner has ruled out of reports; opinions about people.
9. **Markdown and documents** are written with the edit tools, not by shell text tools.
10. Short sentences, one fact each. The reader is the lead or the owner and may read it once.

<!-- /layer: company -->

<!-- layer: product, academorix. -->

## Academorix

- **Never reported** (the owner's ruling of 18 Nov, in any report or message): usage, limits, resets, seats, accounts, sign-in, and the server's configuration. Leave all of it as it is.
- **Where reports go**: the lane's state page (`handover/state-<date>/<lane>.md`), the progress file `/work/state/progress/<lane>.txt` (five lines: tasks, source, remaining, issues, asof) and the consolidated `/work/state/train/BLOCKED.md`; the owner's word comes through the Build Box session.
- **Times** are the build box's `date` (UTC); the owner reads Cairo time.

<!-- /layer: product, academorix -->
