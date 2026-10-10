# Brief: review-2.2-tables-1

## Goal

A PASS / BLOCK verdict on the working-tree changes the brief below asked for (read-only).

## Read first (absolute paths, in this order)

- /Users/akouta/Projects/academorix/docs/specs/051-console-canonical-ux-ia/design.md
- /Users/akouta/Projects/academorix/docs/specs/051-console-canonical-ux-ia/checklist.md
- /Users/akouta/Projects/academorix/docs/briefs/051/2.2-tables-1.md

## Files you may touch

- none (read-only review)

## Files you must not touch

- every file

## Steps

1. Run `git diff --stat` and `git diff -- <each path in the brief's "Files you may touch">`.
2. Follow your agent procedure (scope, decisions, checklist, rules, secrets).

Brief "may touch":

- `apps/console/src/components/dashboard/analytics/academy-dashboard.tsx`
- `apps/console/src/components/dashboard/competition/competition-views.tsx`

## Verify (one at a time, all must exit 0)

- `git diff --stat`

## Report

Your agent's output block (VERDICT / SCOPE / FINDINGS / CHECKLIST).
