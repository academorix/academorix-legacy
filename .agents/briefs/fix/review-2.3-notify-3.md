# Brief: review-2.3-notify-3

## Goal

A PASS / BLOCK verdict on the working-tree changes the brief below asked for (read-only).

## Read first (absolute paths, in this order)

- /Users/akouta/Projects/academorix/docs/specs/051-console-canonical-ux-ia/design.md
- /Users/akouta/Projects/academorix/docs/specs/051-console-canonical-ux-ia/checklist.md
- /Users/akouta/Projects/academorix/docs/briefs/051/2.3-notify-3.md

## Files you may touch

- none (read-only review)

## Files you must not touch

- every file

## Steps

1. Run `git diff --stat` and `git diff -- <each path in the brief's "Files you may touch">`.
2. Follow your agent procedure (scope, decisions, checklist, rules, secrets).

Brief "may touch":

- `apps/console/src/components/dashboard/development/performance-view.tsx`
- `apps/console/src/components/dashboard/enrollment/leads-list.tsx`
- `apps/console/src/components/dashboard/enrollment/leads-view.tsx`
- `apps/console/src/components/dashboard/enrollment/offers-view.tsx`
- `apps/console/src/components/dashboard/enrollment/waitlist-view.tsx`
- `apps/console/src/components/dashboard/facilities/bookings-view.tsx`
- `apps/console/src/components/dashboard/facilities/facilities-view.tsx`
- `apps/console/src/components/dashboard/facilities/facility-drawer.tsx`
- `apps/console/src/components/dashboard/facilities/global-id-links-view.tsx`
- `apps/console/src/components/dashboard/families/families-view.tsx`
- `apps/console/src/components/dashboard/finance-ops/expenses-view.tsx`
- `apps/console/src/components/dashboard/finance-ops/payroll-view.tsx`
- `apps/console/src/components/dashboard/footbar/epts.tsx`
- `apps/console/src/components/dashboard/footbar/suggestions-view.tsx`
- `apps/console/src/components/dashboard/front-desk/reception-view.tsx`
- `apps/console/src/components/dashboard/front-desk/visitors-view.tsx`

## Verify (one at a time, all must exit 0)

- `git diff --stat`

## Report

Your agent's output block (VERDICT / SCOPE / FINDINGS / CHECKLIST).
