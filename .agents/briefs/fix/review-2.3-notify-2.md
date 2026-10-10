# Brief: review-2.3-notify-2

## Goal

A PASS / BLOCK verdict on the working-tree changes the brief below asked for (read-only).

## Read first (absolute paths, in this order)

- /Users/akouta/Projects/academorix/docs/specs/051-console-canonical-ux-ia/design.md
- /Users/akouta/Projects/academorix/docs/specs/051-console-canonical-ux-ia/checklist.md
- /Users/akouta/Projects/academorix/docs/briefs/051/2.3-notify-2.md

## Files you may touch

- none (read-only review)

## Files you must not touch

- every file

## Steps

1. Run `git diff --stat` and `git diff -- <each path in the brief's "Files you may touch">`.
2. Follow your agent procedure (scope, decisions, checklist, rules, secrets).

Brief "may touch":

- `apps/console/src/components/dashboard/commerce/invoice-actions.tsx`
- `apps/console/src/components/dashboard/commerce/kit.tsx`
- `apps/console/src/components/dashboard/commerce/order-create.tsx`
- `apps/console/src/components/dashboard/commerce/payment-plans-view.tsx`
- `apps/console/src/components/dashboard/commerce/refund-flow.tsx`
- `apps/console/src/components/dashboard/commerce/settings-invoicing.tsx`
- `apps/console/src/components/dashboard/commerce/settings-memberships.tsx`
- `apps/console/src/components/dashboard/commerce/take-payment.tsx`
- `apps/console/src/components/dashboard/commerce/wallets-view.tsx`
- `apps/console/src/components/dashboard/competition/competition-views.tsx`
- `apps/console/src/components/dashboard/crud/use-resource.ts`
- `apps/console/src/components/dashboard/development/awards-view.tsx`
- `apps/console/src/components/dashboard/development/goal-create-flow.tsx`
- `apps/console/src/components/dashboard/development/goal-settings-panel.tsx`
- `apps/console/src/components/dashboard/development/goals-kit.tsx`
- `apps/console/src/components/dashboard/development/pathways-view.tsx`

## Verify (one at a time, all must exit 0)

- `git diff --stat`

## Report

Your agent's output block (VERDICT / SCOPE / FINDINGS / CHECKLIST).
