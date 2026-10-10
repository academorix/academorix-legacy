# Brief: review-2.3-notify-6

## Goal

A PASS / BLOCK verdict on the working-tree changes the brief below asked for (read-only).

## Read first (absolute paths, in this order)

- /Users/akouta/Projects/academorix/docs/specs/051-console-canonical-ux-ia/design.md
- /Users/akouta/Projects/academorix/docs/specs/051-console-canonical-ux-ia/checklist.md
- /Users/akouta/Projects/academorix/docs/briefs/051/2.3-notify-6.md

## Files you may touch

- none (read-only review)

## Files you must not touch

- every file

## Steps

1. Run `git diff --stat` and `git diff -- <each path in the brief's "Files you may touch">`.
2. Follow your agent procedure (scope, decisions, checklist, rules, secrets).

Brief "may touch":

- `apps/console/src/components/dashboard/trials/trial-board.tsx`
- `apps/console/src/components/dashboard/trials/trials-view.tsx`
- `apps/console/src/components/help/contact-form.tsx`
- `apps/console/src/components/help/grant-access.tsx`
- `apps/console/src/components/help/grants-list.tsx`
- `apps/console/src/components/impersonation-banner.tsx`
- `apps/console/src/components/onboarding/sample-banner.tsx`
- `apps/console/src/components/operator/operator-view.tsx`
- `apps/console/src/components/studio/board-editor.tsx`
- `apps/console/src/components/studio/drill-library.tsx`
- `apps/console/src/components/studio/lineup-builder.tsx`
- `apps/console/src/components/studio/plan-builder.tsx`
- `apps/console/src/components/studio/studio-kit.tsx`
- `apps/console/src/routes/athletes.tsx`
- `apps/console/src/routes/me-security.tsx`

## Verify (one at a time, all must exit 0)

- `git diff --stat`

## Report

Your agent's output block (VERDICT / SCOPE / FINDINGS / CHECKLIST).
