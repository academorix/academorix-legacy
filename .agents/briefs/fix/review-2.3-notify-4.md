# Brief: review-2.3-notify-4

## Goal

A PASS / BLOCK verdict on the working-tree changes the brief below asked for (read-only).

## Read first (absolute paths, in this order)

- /Users/akouta/Projects/academorix/docs/specs/051-console-canonical-ux-ia/design.md
- /Users/akouta/Projects/academorix/docs/specs/051-console-canonical-ux-ia/checklist.md
- /Users/akouta/Projects/academorix/docs/briefs/051/2.3-notify-4.md

## Files you may touch

- none (read-only review)

## Files you must not touch

- every file

## Steps

1. Run `git diff --stat` and `git diff -- <each path in the brief's "Files you may touch">`.
2. Follow your agent procedure (scope, decisions, checklist, rules, secrets).

Brief "may touch":

- `apps/console/src/components/dashboard/marketing/audience-builder.tsx`
- `apps/console/src/components/dashboard/marketing/campaign-detail.tsx`
- `apps/console/src/components/dashboard/marketing/campaign-wizard/index.tsx`
- `apps/console/src/components/dashboard/marketing/household-marketing.tsx`
- `apps/console/src/components/dashboard/marketing/reports-view.tsx`
- `apps/console/src/components/dashboard/marketing/settings-view.tsx`
- `apps/console/src/components/dashboard/marketing/template-editor.tsx`
- `apps/console/src/components/dashboard/memberships/memberships-view.tsx`
- `apps/console/src/components/dashboard/notifications/bell.tsx`
- `apps/console/src/components/dashboard/notifications/send-announcement.tsx`
- `apps/console/src/components/dashboard/notifications/settings-page.tsx`
- `apps/console/src/components/dashboard/player-card/assessment-entry.tsx`
- `apps/console/src/components/dashboard/private-sessions/private-sessions-view.tsx`
- `apps/console/src/components/dashboard/regions/regions-view.tsx`
- `apps/console/src/components/dashboard/rosters/rosters-view.tsx`
- `apps/console/src/components/dashboard/safety/credentials-view.tsx`

## Verify (one at a time, all must exit 0)

- `git diff --stat`

## Report

Your agent's output block (VERDICT / SCOPE / FINDINGS / CHECKLIST).
