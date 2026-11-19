---
title: Cutting a piece
description: "How an approved branch becomes small pieces for the trains: one concern each, cut from the current base, ticketed with a tip, a risk and an order."
always: false
applies_to: []
manual: true
---

# Cutting a piece

A **piece** is one reviewed concern on its own branch, small enough to be read in one pass. The trains take pieces, never a lane's whole branch.

1. **One concern.** A high-risk subject (a service of the privacy table, money, tenancy, a control file, CI plumbing) is its own piece of about 400 changed lines at most, named `hr-NN-<subject>`. Ordinary work is grouped into larger normal pieces, `nr-NN-<subject>`. Pieces of one series are numbered and stacked in order; a piece's own patch is its diff from the previous piece of the series (the merge-base with the base for the first).
2. **Cut from the current base** (`refs/remotes/gh/launch-base`), cherry-picking the checked commits with `-x`. Branch name `land/<lane>/<piece>`.
3. **Prove it alone.** Work in its own worktree. The merge against the base is clean. The union of the series equals the branch it was cut from, or the difference is named. State the changed lines **not counting tests**.
4. **Quick checks only** on the build machine: `oxfmt`, `oxlint`, the quick typecheck of the one package touched, the unit tests of the files touched. Never the full suite, the end-to-end rows or CI (those are the testbed's and the runners').
5. **Ticket it.** One file per piece, `/work/state/train/tickets/<lane>--<branch with / as _>.txt`, with `branch=`, `tip=` (the full commit), `goal=`, `risk=` (a sentence saying why), `set=` and `order=`. Add `ci-plumbing=yes` with the step that must run and its measurement when the piece touches workflows, CI actions or the scripts CI runs. Add `settings=none` or the setting key when the piece holds a policy choice (a policy choice is an Ops setting with a default and an academy override; a security rule is never loosened by a setting).
6. **A fix after review** is one commit per finding on the same branch, then a new ticket with the new tip. The old ticket is marked superseded, not deleted.
7. **A re-cut** (the base moved) is done once, at boarding. It keeps an earlier approval only by [`carry-over-of-an-approval`](carry-over-of-an-approval.md).
8. A lane never lands, merges, labels or starts CI. It pushes its branch, drops the ticket and says so in its hand-over.
