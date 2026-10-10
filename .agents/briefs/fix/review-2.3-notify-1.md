# Brief: review-2.3-notify-1

## Goal

A PASS / BLOCK verdict on the working-tree changes the brief below asked for (read-only).

## Read first (absolute paths, in this order)

- /Users/akouta/Projects/academorix/docs/specs/051-console-canonical-ux-ia/design.md
- /Users/akouta/Projects/academorix/docs/specs/051-console-canonical-ux-ia/checklist.md
- /Users/akouta/Projects/academorix/docs/briefs/051/2.3-notify-1.md

## Files you may touch

- none (read-only review)

## Files you must not touch

- every file

## Steps

1. Run `git diff --stat` and `git diff -- <each path in the brief's "Files you may touch">`.
2. Follow your agent procedure (scope, decisions, checklist, rules, secrets).

Brief "may touch":

- `apps/console/src/components/config-gate.tsx`
- `apps/console/src/components/dashboard/assistant/assistant-panel.tsx`
- `apps/console/src/components/dashboard/athletes-view.tsx`
- `apps/console/src/components/dashboard/athletes/athlete-profile.tsx`
- `apps/console/src/components/dashboard/athletes/import-flow.tsx`
- `apps/console/src/components/dashboard/athletes/profile-documents.tsx`
- `apps/console/src/components/dashboard/athletes/profile-enrollments.tsx`
- `apps/console/src/components/dashboard/athletes/profile-guardians.tsx`
- `apps/console/src/components/dashboard/athletes/transfer-flow.tsx`
- `apps/console/src/components/dashboard/audit/event-drawer.tsx`
- `apps/console/src/components/dashboard/care/documents-view.tsx`
- `apps/console/src/components/dashboard/care/medical-view.tsx`
- `apps/console/src/components/dashboard/care/messages-view.tsx`
- `apps/console/src/components/dashboard/commerce/cases-view.tsx`
- `apps/console/src/components/dashboard/commerce/discounts-view.tsx`
- `apps/console/src/components/dashboard/commerce/disputes-view.tsx`

## Verify (one at a time, all must exit 0)

- `git diff --stat`

## Report

Your agent's output block (VERDICT / SCOPE / FINDINGS / CHECKLIST).
