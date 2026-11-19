---
title: Checks before a train leaves
description: "What must be true of a piece and its ticket before a train takes it: quick checks, risk, verdict, measurement for CI plumbing."
always: false
applies_to: []
manual: true
---

# Checks before a train leaves

A train leaves with a piece only when every line below is true. A line that cannot be shown is a reason to hold the piece, not to guess.

1. **Quick checks ran** on the build machine and passed: format (`oxfmt`), lint (`oxlint`), the quick typecheck of the one package touched, the unit tests of the files touched. Their results are in the ticket or the hand-over with the command that produced them.
2. **The ticket is complete**: `branch=`, a `tip=` that is the pushed tip, `goal=`, `risk=` with its reason, `set=`, `order=`, `settings=`. A piece whose tip changed after the verdict has a **new** ticket.
3. **Risk is classed**: normal pieces are read by a numbered check seat; a high piece (privacy-table service, money, tenancy, a control file such as rules, hooks or guards, CI plumbing, deletion or retention) is read by the lead. A verdict is a file `/work/state/train/verdicts/<ticket>.PASS`, `.BLOCK` or `.HIGH`, line 1 the full tip it applies to. A verdict for another tip does not count.
4. **CI plumbing has a measurement**: a piece that changes how checks run boards only after the changed step was run by hand (or on a runner) and its raw output lines are on the ticket. No failing command is hidden with `|| true` or `>/dev/null 2>&1` unless the ticket says why that is safe. Reading alone never lands CI plumbing.
5. **Settings direction**: any new policy choice is a setting with a default and an academy override, or the ticket says `settings=none` with the reason.
6. **Privacy and tenancy**: a new tenant-owned table has row-level security enabled and forced and an isolation test; the privacy table in `AGENTS.md` is updated in the same piece when personal data is new.
7. **Nothing leaves the lane's own worktree**: no secret value in any file, log or message; no real provider called by a test; no push to `main`, no merge, no CI run started by the lane.
8. The full suite, the browser rows and the reviews are run **once**, by the testbed and the runners, when the workflow is finished: not here.
