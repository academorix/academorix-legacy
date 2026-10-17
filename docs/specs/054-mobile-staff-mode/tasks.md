# Implementation Plan

## Overview

This plan adds the staff persona to the mobile app in five waves. Each wave ships something a
real staff member can use, behind the module flags.

**Ordering.** Wave 0 is the contract work with no dependency: the decisions, the persona
derivation, the role key list, the console path map and its check, the seed staff and the
analytics catalogue. Wave 1 is the read-mostly manager app: the shell, Today, Athletes,
Incidents, the Alerts inbox and the console handoff (including the console's hint switch).
Wave 2 is the desk and the decisions: check-in with the offline queue, pickup, walk-in, register,
take payment, approvals, expenses, clearance and staff push. Wave 3 adds the Check-in Pass and the
counts-only attention read. Wave 4 is App Store readiness, journeys and the device checklist.

**Owners.** **Claude**: contracts, session and persona, offline queue, push, anything touching
identity, payments or special-category data, and every review. **GLM**: mechanical
pattern-following edits from a brief (i18n keys, list screens that copy an existing one, test
scaffolds), reviewed by Claude. **Human**: decisions, secrets, App Store Connect, physical-device
checks.

**Rules for every task.** No code in this PR; each task lands as its own PR with the
[checklist](checklist.md). `pnpm --filter @academorix/mobile typecheck` and `lint` stay green,
and so does `encore test` for any service touched. Every string goes in
`packages/figentra/i18n/locales/{en,ar,ru}.json`. No password, key or token is written anywhere. Stage
explicit paths.

**Counts.** 47 leaf tasks (Claude 36, GLM 7, Human 4), 5 checkpoints, 5 release waves (0–4) in 8
execution waves. All 64 acceptance criteria in requirements.md are referenced by at least one
`_Requirements:_` trailer, and no trailer points at a criterion that doesn't exist.

## Tasks

### Wave 0 — Contracts (waits on: nothing)

- [ ] 0. Owner decisions
  - [ ] 0.1 Answer OD-1, OD-2, OD-3, OD-4, OD-5 and OD-7 in `decisions.md` (the rest can wait for their wave).
    - Owner: Human · Files: `docs/specs/054-mobile-staff-mode/decisions.md`
    - Acceptance: each row has a decision and a date.
      _Requirements: 2.2, 6.3, 9.5, 11.3_

- [ ] 1. Staff persona (B0)
  - [ ] 1.1 Add `STAFF_MODE_ROLE_KEYS` (owner, admin, branch_manager, front_desk, finance, medical) to `packages/figentra/iam/src/academorix/roles.ts` and export it.
    - Owner: Claude · Files: `packages/figentra/iam/src/academorix/roles.ts`, `packages/figentra/iam/src/index.ts`
    - Acceptance: a unit test asserts it is a subset of `CONSOLE_ROLE_KEYS` and excludes `coach`, `head_coach`, `dsl` and `viewer`.
      _Requirements: 1.1, 1.3_
  - [ ] 1.2 `Persona` gains `"staff"` (`packages/academorix/domain/src/people.ts`); fix every exhaustive `Record<Persona, …>` (mobile `PERSONAS`, `PERSONA_PICTOGRAM`, analytics enums).
    - Owner: Claude · Files: `packages/academorix/domain/src/people.ts`, `apps/mobile/lib/persona.ts`, `apps/mobile/app/switch-profile.tsx`, `packages/figentra/analytics/src/core/events.ts`
    - Acceptance: `pnpm verify` typecheck green; `PERSONAS.staff.root === "/staff"`.
      _Requirements: 1.4, 12.2_
  - [ ] 1.3 `services/platform/identity/me.ts`: `staffPersona(grants)` appends `"staff"` for the active tenant when a Staff Mode Role is held; never written to `memberships`.
    - Owner: Claude (service-builder) · Files: `services/platform/identity/me.ts`, `services/platform/identity/me.test.ts`
    - Acceptance: tests for each of the 9 staff roles (6 → staff, coach / head_coach / dsl / viewer → unchanged); a revoked grant drops staff on the next call; a caller without a staff role gets identical `personas` to before.
    - Verify: `encore test ./identity`
      _Requirements: 1.1, 1.2, 1.3, 1.5_
  - [ ]* 1.4 Contract scenario for `me` with a staff persona (`packages/academorix/api/src/http/contract-scenarios.ts`).
    - Owner: GLM · Acceptance: the recorded scenario includes `personas: ["staff"]` for the seeded owner.
      _Requirements: 1.1_

- [ ] 2. Console path map
  - [ ] 2.1 `ConsoleTarget`, `CONSOLE_PATHS` and `consoleLink(target)` in `apps/mobile/lib/console-url.ts`, appending `?workspace=<slug>` from the active membership; unit tests.
    - Owner: Claude · Files: `apps/mobile/lib/console-url.ts`, `apps/mobile/lib/console-url.test.ts`
    - Acceptance: every kind maps; no target accepts a name; a missing slug omits the hint.
      _Requirements: 9.1, 9.5_
  - [ ] 2.2 `apps/mobile/scripts/check-console-paths.mjs`: parse `apps/console/src/app/router.tsx` (paths + `<Navigate>` redirects) and fail when a `CONSOLE_PATHS` pattern doesn't resolve; wire into `pnpm verify`.
    - Owner: Claude · Files: `apps/mobile/scripts/check-console-paths.mjs`, `apps/mobile/package.json`
    - Acceptance: renaming `health/incidents` in a scratch branch fails the check, naming the target.
      _Requirements: 9.2_

- [ ] 3. Seed and analytics
  - [ ] 3.1 Seed staff demo people (front desk, finance, medical, branch manager) in `services/platform/tenancy/dev-seed-world.ts` and list them in `docs/DEMO-ACCOUNTS.md` (names and roles only).
    - Owner: GLM · Acceptance: `seed:dev` creates them with grants on the demo branches; no password in any file.
      _Requirements: 13.1_
  - [ ] 3.2 Analytics: `staff_task_completed`, `staff_console_handoff`, `desk_queue_replayed`; redact tests refusing ids, names and amounts.
    - Owner: Claude · Files: `packages/figentra/analytics/src/core/events.ts`, `packages/figentra/analytics/src/core/analytics.test.tsx`
      _Requirements: 12.1, 12.2, 12.3_

- [ ] 4. Checkpoint: `pnpm verify` green; `encore test ./identity` green; decisions OD-1/2/4 answered.

### Wave 1 — Manager app, read-mostly (waits on: wave 0, OD-1, OD-2, OD-4)

- [ ] 5. Shell
  - [ ] 5.1 `apps/mobile/lib/staff.ts`: `workspaceProfiles(me)` and `staffTabs(profiles, can, modules)`, pure and unit-tested over all 64 Staff Mode Role combinations × module flags.
    - Owner: Claude · Files: `apps/mobile/lib/staff.ts`, `apps/mobile/lib/staff.test.ts`
    - Acceptance: finance-only → Today, Inbox, Me; medical with `medical.clearance.manage` → + Athletes; front desk → + Desk, Athletes; owner → Today, Inbox, Athletes, Me.
      _Requirements: 3.1, 3.4_
  - [ ] 5.2 `app/staff/_layout.tsx` (NativeTabs, `sidebarAdaptable`, i18n labels, hidden tabs via `staffTabs`), `app/_layout.tsx` stack entries, and placeholder-free tab stacks.
    - Owner: Claude (mobile-builder) · Files: `apps/mobile/app/staff/**/_layout.tsx`, `apps/mobile/app/_layout.tsx`
    - Acceptance: signed in as each seeded staff person, the tab set matches 5.1; no tab is empty.
      _Requirements: 3.1, 3.3, 3.4_
  - [ ] 5.3 Session: the persona pick follows OD-2 (first-sign-in picker, remembered per device per academy); academy switch recomputes personas; `switch-profile` lists staff.
    - Owner: Claude · Files: `apps/mobile/lib/session.tsx`, `apps/mobile/app/switch-profile.tsx`, `apps/mobile/app/index.tsx`
    - Acceptance: Omar (coach + parent + branch manager) sees three entries and the choice survives relaunch; a `dsl`-only account is still refused.
      _Requirements: 1.3, 1.5, 2.1, 2.2, 2.5_
  - [ ] 5.4 Scope chip in the staff header (`AcademyHeader` / `ScopeChip`), and staff queries refetch on scope change.
    - Owner: GLM · Files: `apps/mobile/app/staff/**`, `components/brand/academy-header.tsx`
      _Requirements: 2.3, 2.4_
  - [ ] 5.5 `components/staff/open-in-console-row.tsx` (opens per OD-4; tracks `staff_console_handoff`; copy-link fallback).
    - Owner: Claude · Acceptance: the URL contains only path + `?workspace=`; VoiceOver label "Open <record> in the console".
      _Requirements: 9.1, 9.5, 12.1_

- [ ] 6. Screens
  - [ ] 6.1 Today: compose `useFrontDeskToday`, `useOwnerSnapshot`, `useApprovals`, `useAdminIncidents`, `useNotificationCounts`; counts open their lists; zero states in words; pull-to-refresh; "Updated hh:mm" when offline; quick actions by `useCan`.
    - Owner: Claude (mobile-builder) · Files: `apps/mobile/app/staff/(today)/index.tsx`, `components/staff/count-row.tsx`
    - Acceptance: no child name rendered on Today (test asserts on the seeded names); rows hidden when their module is off.
      _Requirements: 3.2, 3.3, 4.1, 4.2, 4.3, 4.4_
  - [ ] 6.2 Athletes: lookup on `useAdminAthletePage({ q, cursor, limit: 20 })` (FlashList, debounced) and the staff athlete sheet (`useAdminAthlete`, `useTeamMedicalStatus` words only) with call / message guardian and "Open in console".
    - Owner: Claude (mobile-builder) · Files: `apps/mobile/app/staff/(athletes)/index.tsx`, `[id].tsx`
      _Requirements: 3.2, 9.1, 11.2_
  - [ ] 6.3 Incidents list (`useAdminIncidents`) and detail (existing `app/safety/incident/[id].tsx`, reused); report incident reuses `app/safety/report-incident.tsx`.
    - Owner: GLM · Files: `apps/mobile/app/staff/incidents/index.tsx`
      _Requirements: 3.2, 11.1_
  - [ ] 6.4 `gcTime: 0` on `useIncident` and the incident detail reads (B6); privacy cover on staff special-category screens.
    - Owner: Claude · Files: `packages/academorix/api/src/react/safety.tsx`, `apps/mobile/components/ui/privacy-cover.tsx`
    - Acceptance: property 11 test (cache has no incident keys after backgrounding).
      _Requirements: 11.1, 11.4_
  - [ ] 6.5 Inbox shell with segments; Alerts (`useNotifications` filtered to safeguarding / staff / account + `useMyEmergencyAlerts`, acknowledge); Messages segment links to `app/messages` when the module is on.
    - Owner: Claude (mobile-builder) · Files: `apps/mobile/app/staff/(inbox)/index.tsx`
      _Requirements: 3.3, 11.5_
  - [ ] 6.6 Staff Me: profile, persona switch, notification preferences, biometric lock forced on in the staff persona, "Replay tours".
    - Owner: GLM · Files: `apps/mobile/app/staff/(me)/index.tsx`, `apps/mobile/lib/biometrics.tsx`
      _Requirements: 2.1, 11.3_

- [ ] 7. Console side
  - [ ] 7.1 `useWorkspaceHintSwitch()` in the signed-in shell (B7): a member's hint → confirm dialog → `switchTenant` → strip the param; a non-member's hint is ignored; signed out → the path is kept through sign-in.
    - Owner: Claude (console-builder) · Files: `apps/console/src/lib/workspace-hint-switch.tsx`, `apps/console/src/components/dashboard/shell.tsx`, `tests/e2e/console/workspace-hint.spec.ts`
    - Acceptance: e2e: member → switched and lands on the record; non-member → identical to no hint (property 9).
      _Requirements: 9.3, 9.4_
  - [ ] 7.2 Console record entry for the map (B8): `?invoice=` / `?refund=` open their drawers; approvals `?id=` and schedule `?event=` open the record.
    - Owner: GLM (console-builder brief) · Files: `apps/console/src/routes/**` for finance, refunds, front-desk approvals, schedule
      _Requirements: 9.2_

- [ ] 8. Checkpoint: journeys S1-read (owner signs in → Today → athlete → Open in console) and S7 (persona switch) pass on iPhone + iPad simulators; `check-console-paths` green; platform-reviewer PASS.

### Wave 2 — Desk, decisions, push (waits on: wave 1, OD-3, OD-5, OD-7, OD-12)

- [ ] 9. Offline queue (D8)
  - [ ] 9.1 Generalise `apps/mobile/lib/offline-queue.ts` (spec 050 16.2) to lanes on `expo-sqlite`; `useQueueStatus(lane)`; classification and backoff per design.md; scoped to tenant + user; a 401 pauses.
    - Owner: Claude · Files: `apps/mobile/lib/offline-queue.ts`, `apps/mobile/lib/offline-queue.test.ts`, `apps/mobile/package.json` (`expo-sqlite`)
    - Acceptance: unit tests for every error class; payload schema refuses any string field other than ids, stage and ISO time (property 7).
      _Requirements: 7.2, 7.4, 7.5_
  - [ ] 9.2 `deskCheckIn` accepts `observedAt` (B2), bounded to 12 h past / 5 min future, stored as `recordedAt` and passed to `safety.advanceSession`; regenerate the client.
    - Owner: Claude (service-builder) · Files: `services/academy/front-desk/reception.ts`, `services/care/safety/*` (advanceSession `at`), `services/academy/front-desk/front-desk.test.ts`, `packages/academorix/api/src/generated/encore-client.ts`
    - Acceptance: bounds tests; replaying the same key after the idempotency cache is flushed creates no second arrival (property 4).
    - Verify: `encore test ./front-desk ./safety`
      _Requirements: 7.2, 7.3_
  - [ ] 9.3 Board persistence for `frontDeskKeys.board(today)` only, day TTL in the academy timezone; wiped in `session-reset.ts`; sign-out / academy switch warn while the queue holds entries.
    - Owner: Claude · Files: `apps/mobile/lib/query.ts`, `apps/mobile/lib/session-reset.ts`, `apps/mobile/lib/session.tsx`
      _Requirements: 7.1, 7.6, 7.7, 11.6_
  - [ ] 9.4 Conflicts list (spec 050 16.3 screen) extended for the desk lane: Review opens the session, Discard removes; badge on the Desk tab.
    - Owner: Claude · Files: `apps/mobile/app/sync-conflicts.tsx`
      _Requirements: 7.4_

- [ ] 10. Desk
  - [ ] 10.1 Desk board with the tablet layout (three / two / one columns by width class), tiles ≥ 88 pt, state chips with icon + word, "Check in all present" with confirm, queue status in the rail; iPad orientations unlocked.
    - Owner: Claude (mobile-builder) · Files: `apps/mobile/app/staff/(desk)/index.tsx`, `[eventId].tsx`, `components/staff/desk-*.tsx`, `apps/mobile/app.json`
    - Acceptance: iPad 13" landscape shows three columns; ⅓ Split View shows the compact layout; VoiceOver reads each tile's name and state.
      _Requirements: 6.1, 7.1, 13.4_
  - [ ] 10.2 Check-in through the queue: online writes go straight to `useDeskCheckIn`; offline writes enqueue with a pending chip and replay.
    - Owner: Claude · Acceptance: journey S2 (5 online + 5 in airplane mode → 10 recorded once).
      _Requirements: 6.1, 7.1, 7.2_
  - [ ] 10.3 Pickup: `app/staff/desk/pickup.tsx` with `QrScanner` + `useDeskVerifyPickup`; `ok` / `unknown` / `blocked` states per D10; refuses offline with the OD-5 instruction; pickup photo with `cachePolicy: "memory"`.
    - Owner: Claude · Acceptance: journey S3; "Don't release" uses icon + text + haptic, not colour alone.
      _Requirements: 6.2, 6.3, 11.4_
  - [ ] 10.4 Walk-in lookup sheet (`useWalkInLookup`, last 4+ phone digits).
    - Owner: GLM · Files: `apps/mobile/app/staff/desk/walk-in.tsx`
      _Requirements: 6.5_
  - [ ] 10.5 Shared desk device (OD-7, D13): device toggle, idle relock, re-auth for Me, end-of-shift sign-out.
    - Owner: Claude · Files: `apps/mobile/lib/biometrics.tsx`, `apps/mobile/app/staff/(me)/shared-device.tsx`
      _Requirements: 11.3_

- [ ] 11. Money and registration
  - [ ] 11.1 Commerce B4: `GET /commerce/admin/payers?q=&cursor=&limit=` and `GET /commerce/admin/invoices?payerId=`; isolation test; client + hooks.
    - Owner: Claude (service-builder) · Files: `services/money/commerce/api-admin.ts`, `services/money/commerce/isolation.test.ts`, `packages/academorix/api/src/http/routes-money.ts`, `packages/academorix/api/src/react/commerce.tsx`
    - Verify: `encore test ./commerce`
      _Requirements: 8.1_
  - [ ] 11.2 Take payment sheet: payer search → open invoices → `useRecordInvoicePayment` (cash / card terminal + reference), or product → `useCreateOrder` + `useRecordDeskPayment`; confirm step with `formatMoney`; disabled offline; hidden without `payments.record_desk`.
    - Owner: Claude · Files: `apps/mobile/app/staff/pay/index.tsx`
    - Acceptance: journey S4 (cash payment recorded once; the double-tap test sends one idempotency key).
      _Requirements: 8.1, 8.2, 8.3_
  - [ ] 11.3 Register athlete stepper on `validateAthleteDraft` + `useRegistrationOptions` + `useCreateAthlete`; no medical notes field (the guardian's medical card covers it); success actions Check in now / Take payment / Open in console.
    - Owner: Claude (mobile-builder) · Files: `apps/mobile/app/staff/register.tsx`
      _Requirements: 8.4, 8.5_

- [ ] 12. Decisions
  - [ ] 12.1 Needs action segment: merged `useApprovals` + `useExpenses({ status: "submitted" })`, SLA badge, detail sheets with approve / reject (reason required), threshold confirm (OD-12), blocker text + Open in console when the server says no; no bulk.
    - Owner: Claude · Files: `apps/mobile/app/staff/(inbox)/index.tsx`, `approval/[id].tsx`, `expense/[id].tsx`, `components/staff/decision-bar.tsx`
    - Acceptance: journeys S1 (refund) and S5 (expense); a finance user sees no approval kinds they can't decide as actionable.
      _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5_
  - [ ] 12.2 Record clearance (medical): `useMedicalRoster` → `useMedicalProfile` (`gcTime: 0`, audited) → `useRecordClearance` when `canManageClearances`; status words only for non-medical viewers.
    - Owner: Claude · Files: `apps/mobile/app/staff/clearance/[athleteId].tsx`
    - Acceptance: journey S6 with `medicalRecords` on; the access log shows the read.
      _Requirements: 11.1, 11.2_

- [ ] 13. Staff push (B5)
  - [x] 13.1 Domain: category `staff` and its kinds; preferences row (mutable except `incident_reported_staff`); kind-only templates in en / ar / ru.
    - Owner: Claude · Files: `packages/academorix/domain/src/notifications.ts`, `services/platform/notifications/templates.ts`, `services/platform/notifications/notifications.test.ts`
    - Acceptance: property 10 test renders every staff, safeguarding and emergency template with seeded data and finds no athlete name.
      _Requirements: 10.1, 10.3, 10.4_
  - [ ] 13.2 Emitters: front-desk (approval requested), finance (expense submitted), people (registration submitted), medical (clearance due, daily cron), safety (incident reported → `safety.manage` holders in scope); recipients resolved server-side from grants.
    - Owner: Claude (service-builder) · Files: `services/{front-desk,finance,people,medical,safety}/*`
    - Verify: `encore test` for each service, including that a holder outside the record's scope gets no intent.
      _Requirements: 10.1_
  - [ ] 13.3 Routing: a staff push switches persona (and academy, membership-checked) and opens the record; priming screen on first staff entry (TASKLIST 5.5).
    - Owner: Claude · Files: `apps/mobile/app/+native-intent.tsx`, `apps/mobile/lib/push.ts`
    - Acceptance: `simctl push` test lands on the approval sheet from a cold start in another persona.
      _Requirements: 10.2, 10.5_

- [ ] 14. Checkpoint: journeys S1–S6 and S8 green on iPhone 17 Pro + iPad Pro 13"; `encore test` green for front-desk, commerce, notifications, finance, medical, safety, people; security-review on the queue, push and pickup; platform-reviewer PASS.

### Wave 3 — Check-in Pass and attention read (waits on: wave 2, OD-8)

- [ ] 15. Check-in Pass (B3)
  - [ ] 15.1 `POST /front-desk/passes/check-in` (guardian / athlete for own child, HMAC with `secret("CheckInPassKey")`, 10 min) and `POST /front-desk/check-in/scan` (idempotent; one session → check in; several → choose); `checkin_pass_uses` via `scopedTable()`; isolation test. Report the new secret name; a human sets its value.
    - Owner: Claude (service-builder) · Files: `services/academy/front-desk/passes-checkin.ts`, migration, tests
      _Requirements: 6.4_
  - [ ] 15.2 Family / athlete pass screen (rotating QR, brightness up) and desk scanner accepting the pass.
    - Owner: Claude (mobile-builder) · Files: `apps/mobile/app/family/**`, `apps/mobile/app/athlete/**`, `apps/mobile/app/staff/desk/pickup.tsx` (scanner modes)
      _Requirements: 6.4_
- [ ] 16. Attention read (B1)
  - [ ] 16.1 Measure Today p95 on staging; if over 800 ms, add `GET /front-desk/attention` (counts only) with finance and safety count endpoints, and switch Today to it.
    - Owner: Claude · Acceptance: before/after p95 recorded in the Execution Log; response has no string field other than ids and ISO times.
      _Requirements: 4.2_
- [ ] 17. Checkpoint: pass scan journey on a physical iPad + iPhone (human).

### Wave 4 — App Store and release (waits on: wave 2; wave 3 optional)

- [ ] 18. Store readiness
  - [x] 18.1 Camera usage string, iPad all orientations, privacy nutrition label notes in `docs/MOBILE-RELEASE.md`.
    - Owner: Claude · Files: `apps/mobile/app.json`, `docs/MOBILE-RELEASE.md`
      _Requirements: 13.2, 13.4, 13.5_
  - [x] 18.2 Owner account-deletion refusal "transfer ownership first" with console target (B9).
    - Owner: Claude (service-builder) · Files: `services/platform/identity/*`
      _Requirements: 13.3_
  - [ ] 18.3 Create staging demo staff (one per profile) and enter the credentials and review steps in App Store Connect (OD-11).
    - Owner: Human
      _Requirements: 13.1_
  - [ ] 18.4 Device checklist: desk iPad with Wi-Fi toggled, camera scan in real light, locked-phone push shows no child name, shared-device relock, Arabic RTL desk layout.
    - Owner: Human
      _Requirements: 6.2, 7.2, 10.3, 11.3_
  - [ ] 18.5 Turn on `frontDesk` (and per OD-3 `expenses`, `medicalRecords`, `messages`) in `packages/academorix/api/src/flags.ts` for the release.
    - Owner: Human decides, Claude edits · Files: `packages/academorix/api/src/flags.ts`
      _Requirements: 3.3_
- [ ] 19. Checkpoint: TestFlight build with staff mode; owner sign-off.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["0.1", "1.1", "1.2", "2.1", "3.1", "3.2"] },
    { "id": 1, "tasks": ["1.3", "1.4", "2.2", "5.1", "5.5", "6.4", "7.1", "7.2"] },
    { "id": 2, "tasks": ["5.2", "5.3", "5.4", "6.1", "6.2", "6.3", "6.5", "6.6"] },
    { "id": 3, "tasks": ["9.1", "9.2", "11.1", "13.1", "10.4", "10.5", "12.2"] },
    { "id": 4, "tasks": ["9.3", "9.4", "10.1", "11.2", "11.3", "12.1", "13.2"] },
    { "id": 5, "tasks": ["10.2", "10.3", "13.3", "18.1", "18.2"] },
    { "id": 6, "tasks": ["15.1", "16.1", "18.3"] },
    { "id": 7, "tasks": ["15.2", "18.4", "18.5"] }
  ]
}
```

The graph's waves are execution waves (at most 8 tasks run together); the plan's Waves 0–4 above
are release waves. Dependencies that set the order: 1.3 needs 1.1 and 1.2; every screen needs the
shell (5.1, 5.2) and the persona (1.3); 5.5 needs 2.1; 7.2 waits for 2.2 to name the failing
targets; 9.3, 9.4 and 10.2 need the queue (9.1); 10.2 needs 9.2 for `observedAt`; 11.2 needs 11.1;
12.1 and 12.2 need the inbox shell (6.5); 13.2 needs 13.1, and 13.3 needs 13.2; 15.2 needs 15.1;
18.4 needs every wave-2 task.

## Notes

### Execution Log

| Task | Criteria | Command | Exit | Evidence |
| --- | --- | --- | --- | --- |
| — | — | — | — | spec authored 2026-10-10; no code |
