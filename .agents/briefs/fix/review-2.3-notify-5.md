# Brief: review-2.3-notify-5

## Goal

A PASS / BLOCK verdict on the working-tree changes the brief below asked for (read-only).

## Read first (absolute paths, in this order)

- /Users/akouta/Projects/academorix/docs/specs/051-console-canonical-ux-ia/design.md
- /Users/akouta/Projects/academorix/docs/specs/051-console-canonical-ux-ia/checklist.md
- /Users/akouta/Projects/academorix/docs/briefs/051/2.3-notify-5.md

## Files you may touch

- none (read-only review)

## Files you must not touch

- every file

## Steps

1. Run `git diff --stat` and `git diff -- <each path in the brief's "Files you may touch">`.
2. Follow your agent procedure (scope, decisions, checklist, rules, secrets).

Brief "may touch":

- `apps/console/src/components/dashboard/safety/emergency-view.tsx`
- `apps/console/src/components/dashboard/safety/incidents-view.tsx`
- `apps/console/src/components/dashboard/safety/raise-concern-drawer.tsx`
- `apps/console/src/components/dashboard/safety/safeguarding-view.tsx`
- `apps/console/src/components/dashboard/schedule/attendance-register-drawer.tsx`
- `apps/console/src/components/dashboard/schedule/calendar-sync-page.tsx`
- `apps/console/src/components/dashboard/schedule/move-dialog.tsx`
- `apps/console/src/components/dashboard/schedule/new-session-flow.tsx`
- `apps/console/src/components/dashboard/schedule/subscribe-drawer.tsx`
- `apps/console/src/components/dashboard/settings/branding-page.tsx`
- `apps/console/src/components/dashboard/settings/framework/setting-field.tsx`
- `apps/console/src/components/dashboard/settings/plan-page.tsx`
- `apps/console/src/components/dashboard/settings/users-access-page.tsx`
- `apps/console/src/components/dashboard/sports-settings-view.tsx`
- `apps/console/src/components/dashboard/staff/staff-invite-flow.tsx`
- `apps/console/src/components/dashboard/teams/team-create-flow.tsx`

## Verify (one at a time, all must exit 0)

- `git diff --stat`

## Report

Your agent's output block (VERDICT / SCOPE / FINDINGS / CHECKLIST).
