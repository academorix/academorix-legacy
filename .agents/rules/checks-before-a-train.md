---
title: Checks before a train leaves
description: "What must be true of a piece and its ticket before a train takes it: quick checks, risk, verdict, measurement for CI plumbing."
always: false
applies_to: []
manual: true
---

<!-- layer: company (Figentra). Product-neutral. Moves to the private @figentra registry package. -->

# Checks before a train leaves

A train leaves with a piece only when every line below is true. A line that cannot be shown is a reason to hold the piece, not to guess.

1. **Quick checks ran** on the build machine and passed: format, lint, the quick typecheck of the one package touched, the unit tests of the files touched. Their results are in the ticket or the hand-over with the command that produced them.
2. **The ticket is complete**: branch, a tip that is the pushed tip, goal, risk with its reason, set, order, settings. A piece whose tip changed after the verdict has a **new** ticket.
3. **Risk is classed**: normal pieces are read by a check seat; a high piece (money, sign-in, personal data, a control file such as rules, hooks or guards, CI plumbing, deletion or retention) is read by the lead. A verdict is a file whose first line is the full tip it applies to; a verdict for another tip does not count.
4. **CI plumbing has a measurement**: a piece that changes how checks run boards only after the changed step was run by hand (or on a runner) and its raw output lines are on the ticket. No failing command is hidden (`|| true`, discarded output) unless the ticket says why that is safe. Reading alone never lands CI plumbing.
5. **Settings direction**: any new policy choice is a setting with a default and a tenant override, or the ticket says `settings=none` with the reason.
6. **Privacy and tenancy**: a new table of tenant data has row-level security enabled and forced and an isolation test; the privacy inventory is updated in the same piece when personal data is new.
7. **Nothing leaves the lane's own worktree**: no secret value in any file, log or message; no real provider called by a test; no push to the main branch, no merge, no CI run started by the lane.
8. The full suite, the browser rows and the reviews are run **once**, by the testbed and the runners, when the workflow is finished: not on the build machine.

<!-- /layer: company -->

<!-- layer: product, academorix. -->

## Academorix

- **Quick checks**: `oxfmt`, `oxlint`, `pnpm --filter <package> typecheck`; unit tests with `lane-test <service>`, one service at a time.
- **Verdicts**: `/work/state/train/verdicts/<ticket>.PASS`, `.BLOCK`, `.HIGH` (line 1 the full tip); review queues `/work/state/train/review-queue/<seat>.txt`; claim with `check-claim <seat>`; the classes of HIGH are in `/work/state/train/risk-class-v2-table.md`.
- **CI plumbing**: workflows in `.github/workflows`, CI actions, `ci/scripts` and the scripts `repo-check` runs; the ticket says `ci-plumbing=yes` and names the step.
- **Privacy**: the PII table in the root `AGENTS.md`; every table of tenant data has row-level security enabled and forced.
- **Settings**: a policy choice is an Ops setting with a default and an academy override.
- **GitHub**: nothing here starts a CI run; the train does. Never merge on red; never push to `main`.

<!-- /layer: product, academorix -->
