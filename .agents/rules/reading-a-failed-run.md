---
title: Reading a failed run
description: "How to read a red CI or train run: the raw lines first, whose failure it is, what to record, and what never to do."
always: false
applies_to: []
manual: true
---

# Reading a failed run

1. **Never start, re-run, cancel or retrigger it.** The trains and the build deputy do that. An empty push to retrigger is never done. If the box cannot read the run (the box's `gh` login gets 404 on some runs), say `BLOCKED (access)`, name the run and the action needed, and stop: do not guess from memory.
2. **Raw lines first.** Find the first failing command and copy its lines as printed (job, step, exit code, the last lines before the error). Do not summarise before quoting.
3. **Say whose failure it is**, with the evidence that decides it:
   - **the piece's**: the failing file or test is in the piece's diff, or only fails with it applied;
   - **the base's** (a red item): it fails the same way on the base without the piece; it goes to the integrator who owns the red items, with the lines;
   - **the runner's**: the same step passes on the next runner or a measurement run elsewhere; name the daemon, lock, slot, port or disk that was the cause, as printed.
4. **A job that went green without running its tests is a defect**, not a pass: look for a skipped step, an affected-set that was empty, a failure hidden by `|| true`.
5. **A flaky test is a finding** about the test or the code, never a retry; find what is slow or racy before widening a timeout.
6. **Record**: the run id, the tip it ran on, the first failing step, the raw lines, the verdict (piece / base / runner / unknown), what was not read and why. Times are copied from `date`.
7. **A fix is proved by lines**, on a runner or by running the changed step, not by reading it.
8. Never put a secret value, a token or personal data from a log into a report; quote the shape and the line number.
