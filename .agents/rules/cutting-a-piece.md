---
title: Cutting a piece
description: "How an approved branch becomes small pieces for the trains: one concern each, cut from the current base, ticketed with a tip, a risk and an order."
always: false
applies_to: []
manual: true
---

<!-- layer: company (Figentra). Product-neutral. Moves to the private @figentra registry package. -->

# Cutting a piece

A **piece** is one reviewed concern on its own branch, small enough to be read in one pass. The trains take pieces, never a lane's whole branch.

1. **One concern.** A high-risk subject (personal data, money, tenancy, a control file, CI plumbing) is its own small piece of about 400 changed lines at most. Ordinary work is grouped into larger normal pieces. Pieces of one series are numbered and stacked in order; a piece's own patch is its diff from the previous piece of the series (the merge-base with the base for the first).
2. **Cut from the current base**, cherry-picking the checked commits with `-x`, on a branch of its own.
3. **Prove it alone.** Work in its own worktree. The merge against the base is clean. The union of the series equals the branch it was cut from, or the difference is named. State the changed lines **not counting tests**.
4. **Quick checks only** on the build machine: format, lint, the quick typecheck of the one package touched, the unit tests of the files touched. Never the full suite, the end-to-end rows or CI.
5. **Ticket it.** One file per piece with the branch, the full tip, the goal, the risk (a sentence saying why), the set and the order. Add `ci-plumbing=yes` with the step that must run and its measurement when the piece touches how checks run. Add `settings=none` or the setting key when the piece holds a policy choice (a policy choice is a setting with a default and a tenant override; a security rule is never loosened by a setting).
6. **A fix after review** is one commit per finding on the same branch, then a new ticket with the new tip. The old ticket is marked superseded, not deleted.
7. **A re-cut** (the base moved) is done once, at boarding. It keeps an earlier approval only by the carry-over procedure.
8. A lane never merges, labels or deploys. It pushes its branch, drops the ticket and says so in its hand-over.

<!-- /layer: company -->

<!-- layer: product, academorix. -->

## Academorix

- **Base**: `refs/remotes/gh/launch-base`. Branch names `land/<lane>/<piece>`; high-risk pieces `hr-NN-<subject>`, normal pieces `nr-NN-<subject>`.
- **Tickets**: `/work/state/train/tickets/<lane>--<branch with / as _>.txt` with `branch=`, `tip=`, `goal=`, `risk=`, `set=`, `order=`, `ci-plumbing=`, `settings=`; superseded tickets move to `/work/state/train/superseded`.
- **Quick checks**: `oxfmt`, `oxlint`, the package's own typecheck; never `pnpm verify`, never a browser run on box 1.
- **Settings**: a policy choice is an Ops setting with a default and an academy override.
- **Pushing**: lanes push their own branch to the box hub (`/work/git/academorix.git`); the build deputy and the train merge.
- **Procedures** live in `.agents/rules/`.

<!-- /layer: product, academorix -->
