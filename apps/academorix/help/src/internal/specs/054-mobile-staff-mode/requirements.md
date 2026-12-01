# Requirements Document

## Intake

**Problem:** Academy staff who are not coaches can't use the mobile app at all. Today an owner,
admin, branch manager, front-desk clerk, finance or medical person signs in on a phone and is
signed out again with "This account uses the Academorix web dashboard"
(`apps/academorix/mobile/src/components/session/session.tsx` `load()` → `isConsoleOnly` / `refuseOnMobile`,
`packages/figentra/identity/src/core/policy.ts`). Their daily work away from a desk includes approving a
refund, seeing an alert, checking a child in at the door or taking a cash payment. All of it means
finding a laptop. The owner approved a small staff mode on 2026-10-10 (the retired TASKLIST §4b (git history; open rows are in `cbc6fc6270:docs/history/REMAINING-TASKS.md` section 15),
item 5.7): a few tasks per role on the phone, and an "Open in console" deep link for everything
else.

**Risk class:** critical. Staff mode shows children's personal data on a phone (names, guardians,
pickup people, incidents, and for medical staff special-category data), takes money (desk
payments), opens a camera at the gate, and changes who the App Store reviewer sees. The pickup
scanner is a child-safety control.

**Lifecycle path:** full spec. It adds a persona, a tab set, a write path that must work offline,
new push kinds, backend gaps across five services and a console deep-link contract.

## Discovery

**Current behaviour:**

- Personas: `Persona = "coach" | "family" | "athlete"` (`packages/academorix/domain/src/core/people/people.ts:30`).
  `me.personas` comes from `identity.memberships.personas` (`text[]`, `services/platform/identity/accounts/src/database/entities/entities.ts:31`,
  `services/platform/identity/accounts/src/modules/identity/actions/me.action.ts`). Staff invites and academy sign-up add a membership with
  `personas: []` (`services/platform/identity/iam/src/modules/staff_invites/actions/invites.action.ts:388`, `services/platform/identity/tenancy/src/modules/tenancy/actions/signup.action.ts:205`), so every
  non-coach staff account is console-only. `me.consoleRole` is set from the grants
  (`consoleRoleOf`, `services/platform/identity/accounts/src/modules/identity/actions/me.action.ts:64`).
- Persona choice: `load()` picks the remembered persona (SecureStore `academorix.persona`), or
  falls back to `personas[0]`. `app/index.tsx` redirects to `PERSONAS[persona].root`, and
  `app/switch-profile.tsx` switches between `me.personas`.
- Roles (`packages/figentra/iam/src/academorix/roles.ts`): console roles are `owner`, `admin`,
  `branch_manager`, `front_desk`, `finance`, `medical` and `coach`. Staff-only roles are
  `head_coach`, `dsl` and `viewer`. The bundles this spec relies on:
  `branch_manager` holds `reception.checkin`, `approvals.view`, `payments.record_desk`,
  `safety.manage`, `expenses.view`, `messages.send`, `athletes.view` and `leave.approve`.
  `front_desk` holds `reception.use`, `reception.checkin`, `athletes.create`, `athletes.enroll`,
  `payments.record_desk`, `orders.manage` and `approvals.view`. `finance` holds
  `expenses.approve`, `expenses.pay`, `approvals.view` and `refunds.request`. `medical` holds
  `medical.profile.read`, `medical.profile.edit` and `medical.clearance.manage`. `owner` and
  `admin` hold `*`, which never reaches the restricted permissions.
- Front desk on mobile today is a coach-tab entry for coaches who hold `reception.checkin`
  (`components/front-desk/front-desk-entry.tsx`) that opens `app/front-desk/index.tsx` (tap to
  check in, `useReceptionBoard` + `useDeskCheckIn`). The desk pickup hook `useDeskVerifyPickup`
  exists, but no mobile screen uses it. The coach gate uses `useVerifyPickup` with
  `components/safety/qr-scanner.tsx` (expo-camera, pickup QR or a 6-digit code).
- Console link: `apps/academorix/mobile/src/functions/console-url.function.ts` `consoleUrl(path)` (origin
  `console.academorix.com` / `staging.console.academorix.com` / `localhost:3200`). It has one
  caller (`components/onboarding/onboarding-cards.tsx`) and no workspace hint. The console reads a
  workspace hint (`?workspace=<slug>` or `<slug>.academorix.app`) only on sign-in and in
  `config-gate.tsx` (`apps/academorix/console/src/functions/workspace-host.function.ts`), never for a signed-in session.
- Module flags (`packages/academorix/api/src/core/flags.ts`): `frontDesk`, `expenses`, `medicalRecords` (clearance
  writes), `messages` and `reports` are `pilot: false` (off in staging and production).
  `incidents`, `pickup`, `payments`, `invoices`, `athletes`, `emergency` and `medical` (status)
  are `pilot: true`.
- Push: `apps/academorix/mobile/src/functions/push.function.ts` (expo-notifications adapter). The server sends through Expo
  push (`services/platform/notifications/src/modules/notifications/services/channels.service.ts:166`). The notification kinds
  (`packages/academorix/domain/src/core/comms/notifications.ts`) have no staff work-queue kind: there's nothing for
  approval requested, expense submitted, registration submitted or clearance due.
- Offline: spec 050 tasks 16.1–16.3 plan a mutation queue for attendance and RSVP (not built,
  BACKLOG 4.10). `expo-sqlite` isn't a dependency. `deskCheckIn` is idempotent on
  `Idempotency-Key` (cache store, 24 h) and also skips arrivals already recorded per
  (event, stage, athlete) (`services/academorix/academy/reception/src/modules/front_desk/actions/reception.action.ts:210`). It stamps `recordedAt` with
  server time and accepts no client observation time.
- Layout: `app.json` `"orientation": "portrait"`, `"supportsTablet": true`. Width classes and
  master/detail live in `lib/layout.ts` and `components/ui/adaptive.tsx`.
- Special-category reads already use `gcTime: 0` (`packages/academorix/api/src/core/react/medical.tsx:71`,
  `safety.tsx:130`).

**Repository topology:** `apps/academorix/mobile` (persona, session, tabs, screens, push, offline queue),
`packages/academorix/domain` (`Persona`, notification kinds), `packages/figentra/identity` (`isConsoleOnly`),
`packages/figentra/iam` (role keys, `STAFF_MODE_ROLE_KEYS`), `packages/academorix/api` (hooks, HTTP routes),
`packages/figentra/analytics` (catalogue), `services/platform/identity/accounts` (`me` persona derivation),
`services/academorix/academy/reception` (check-in observation time, scan, attention counts), `services/platform/notifications`
(staff kinds, routing), `services/academorix/money/finance`, `services/academorix/care/medical`, `services/academorix/money/commerce`,
`services/academorix/care/safety` (emit staff intents), `apps/academorix/console` (signed-in workspace hint, deep-link
landing), `packages/figentra/i18n` (strings in en, ar and ru).

**Dependencies:** spec 050 (route inventory, session isolation 12.x, push unregister 14.2,
offline banner and queue 16.1–16.3, notification routing 16.4, biometric lock 17.x, tablet layout
2.x); spec 051 2.1 (canonical console routes, which the deep-link map must follow); `expo-sqlite`
(new, Expo SDK 57); `expo-camera` (present).

**Ownership:** `mobile-builder` (screens), `service-builder` (backend gaps), `console-builder`
(deep-link landing), `test-engineer` (journeys, isolation tests), `security-review` and
`architecture-guardian` (new persona, push PII), the owner (decisions in `decisions.md`).

**Constraints:** `AGENTS.md` rules 1–10. Screens use `@academorix/api/react` hooks only, persona is
presentation, the server decides (`canCheckIn`, `can.decide`, `canApprove`,
`canManageClearances`), money is in minor units with `formatMoney`, writes go through `use*`
mutations with idempotency keys, and tenant and scope come from the session. Also the PII table
in `AGENTS.md` (medical never cached, no child name in a notification); `not-built-yet.md` (no sync
engine: a mutation queue only); `.agents/rules/secrets.md` (no key or token in a file).

**Sources:**

| Source | What it established |
| --- | --- |
| `apps/academorix/mobile/src/components/session/session.tsx`, `lib/persona.ts`, `app/index.tsx`, `app/switch-profile.tsx` | persona choice and the console-only refusal |
| `packages/figentra/identity/src/core/policy.ts`, `services/platform/identity/accounts/src/modules/identity/actions/me.action.ts` | `isConsoleOnly`, `consoleRole`, where `personas` come from |
| `packages/figentra/iam/src/academorix/roles.ts` | role bundles, `CONSOLE_ROLE_KEYS`, `STAFF_ROLE_KEYS` |
| `packages/academorix/api/src/react/*.tsx`, `packages/academorix/api/src/http/routes*.ts` | the hooks and endpoints each task needs (design.md § Screen inventory) |
| `services/academorix/academy/reception/src/modules/front_desk/actions/reception.action.ts`, `services/academorix/money/finance/src/modules/finance/services/present.service.ts`, `services/academorix/care/medical/src/modules/medical/actions/api.action.ts`, `services/academorix/money/commerce/src/modules/commerce/actions/api-admin.action.ts` | server flags, idempotency, desk payment methods |
| `packages/academorix/api/src/core/flags.ts` | which modules are off in staging and production |
| `packages/academorix/domain/src/core/comms/notifications.ts`, `services/platform/notifications/src/modules/notifications/services/channels.service.ts` | notification kinds, Expo push |
| `apps/academorix/console/src/app/router.tsx`, `apps/academorix/console/src/functions/workspace-host.function.ts`, `apps/academorix/help/src/internal/runbooks/staging.md` | console paths, workspace hint, origins |
| `apps/academorix/help/src/internal/specs/050-mobile-e2e/*` | queue, push routing, biometric lock, tablet work this spec builds on |

## Introduction

Staff mode is a fourth mobile persona, **staff**. Academy staff who hold a Staff Mode Role open it.
It isn't a second console. Each role gets the few tasks it does away from a desk, and every other
record gets one action, "Open in console", that opens the same record in the web console, in the
right academy.

**Users:** the Manager (owner, admin, branch manager), the Desk Clerk (front desk, often on a
shared iPad), the Back Office (finance, medical), the Multi-role Member (for example a coach who
is also a parent and a branch manager), the App Reviewer, the Mobile App, the Console.

**Business outcome:** a manager clears approvals and sees alerts from the phone. A front desk runs
check-in, pickup and walk-in payments on an iPad, keeps working through a Wi-Fi drop, and never
needs a laptop at the door. The console stays the place for everything else.

**In scope:** the `staff` persona and its derivation; the staff tab set; the screens in
Requirements 4–9; the persona switch and the scope switcher for staff; the tablet desk layout;
the offline queue for desk check-in; push for alerts and approvals; the console deep-link map and
the console's signed-in workspace hint; App Store submission changes; security and analytics for
all of the above; the backend gaps in design.md § Missing backend.

**Out of scope:** changes to the coach, family and athlete apps (except the coach Front desk
entry, which keeps working). Console features. Safeguarding cases on mobile (DSL stays
console-only). Payroll, reports, settings, CRM pipelines and bulk actions on mobile. Card-present
payments on the phone (Tap to Pay, decision OD-6). A separate staff app binary (decision OD-1).
A sync engine.

**Measurable success:** an owner signs in on iPhone and approves a refund in ≤ 3 taps from the
push (5.3, 8.2). A desk clerk checks 20 children into a session on iPad in under 60 s, with
Wi-Fi off for half of them, and every check-in lands exactly once (6.1, 7.2). Every staff screen
offers "Open in console" for records it can't edit, and the link lands on the same record in the
same academy (9.1, 9.3). No push payload names a child (10.3).

## Glossary

| Term | Definition |
| --- | --- |
| Staff Mode Role | One of `owner`, `admin`, `branch_manager`, `front_desk`, `finance`, `medical` (`STAFF_MODE_ROLE_KEYS`, new in `packages/figentra/iam`). `coach` and `head_coach` keep the coach persona. `dsl` and `viewer` alone stay console-only. |
| Staff Persona | The persona `"staff"`. The server adds it to `me.personas` when the caller holds a Staff Mode Role in the active academy. It is derived from grants and never stored on the membership. |
| Workspace Profile | The layout a staff member sees, picked from their Staff Mode Roles: `manager` (owner, admin, branch manager), `desk` (front desk), `back_office` (finance, medical). A person with several gets the union. It's presentation only. |
| Staff Tab Set | The tabs under `/staff`: Today · Desk · Inbox · Athletes · Me. Each tab shows only for the Workspace Profiles that use it (design.md D3). |
| Inbox | The staff tab that merges Needs action (approvals, expenses awaiting decision), Alerts (safety and emergency notifications) and Messages. |
| Console Target | A typed record reference (`{ kind: "athlete", id }`, `{ kind: "invoice", id }` …) that `consoleLink()` turns into a console URL with the workspace hint. |
| Workspace Hint | `?workspace=<slug>` on a console URL. It is a hint the console checks against the person's memberships, never an authority. |
| Desk Queue | The persisted, per-user-and-academy queue of desk check-ins made while the device can't reach the API. Each entry carries an idempotency key and an observation time. |
| Conflict | A queued write the server refused on replay (`failed_precondition`, `invalid_argument`, `permission_denied`, `not_found`). It's kept for a human to review and never retried automatically. |
| Check-in Pass | A short-lived, signed QR shown in the family or athlete app that the desk scans to check a child in (Requirement 6.4). |
| Staff Push | A push notification of the new `staff` category (approval requested, expense submitted, registration submitted, clearance due, incident reported) or an existing safeguarding or emergency kind sent to staff. |
| Special-Category Screen | A screen showing medical, injury, clearance or incident detail. |

## Requirements

### Requirement 1: Let staff into the app with a staff persona

**User Story:** As an owner, I want to sign in on my phone and land in a staff view, so that I'm
not turned away to the web dashboard.

#### Acceptance Criteria

1. WHEN `GET /identity/me` is answered for a caller with a Staff Mode Role in the active academy, THE identity service SHALL include `"staff"` in `personas`, derived from the caller's grants and never stored in `memberships.personas`.
2. WHEN a Staff Mode Role grant is revoked or expires, THE next `me` response SHALL omit `"staff"`, and THE Mobile App SHALL leave the staff tab set on its next `me` refresh.
3. IF a caller holds only `dsl`, `viewer` or no role, THEN THE Mobile App SHALL keep refusing with the console-only message.
4. THE `Persona` type SHALL include `"staff"`, and THE `PERSONAS` map SHALL give it the root `/staff`, a label, a description and an SF symbol.
5. THE Mobile App SHALL keep the coach, family and athlete tab sets unchanged, and THE coach Front desk entry SHALL keep working for coaches who hold `reception.checkin`.

### Requirement 2: Switch persona and scope

**User Story:** As someone who is a coach, a parent and a branch manager, I want to move between
my views and between my branches, so that I see the right work.

#### Acceptance Criteria

1. WHILE a member has more than one persona, THE switch-profile sheet SHALL list each persona with its label, and THE choice SHALL persist per device per academy.
2. WHEN a member with a Staff Persona signs in for the first time on a device, THE Mobile App SHALL open the persona chosen by the rule in decisions.md OD-2.
3. WHILE the Staff Persona is active, THE academy header SHALL show the scope chip, and THE switch-scope sheet SHALL list only nodes inside the caller's grants (`resolveActiveScope`).
4. WHEN the active scope changes, THE staff screens SHALL refetch with the new `X-Scope-Path`, and THE Desk Queue SHALL keep each entry's own event, never re-targeting it.
5. WHEN a member switches academy, THE Mobile App SHALL recompute personas from the new `me` and fall back to the first available persona if staff isn't one.

### Requirement 3: Show each role only its tasks

**User Story:** As a finance person, I want a short app with my approvals and alerts, so that I'm
not lost in screens meant for others.

#### Acceptance Criteria

1. THE Staff Tab Set SHALL show Today, Inbox and Me to every Workspace Profile; Desk to `desk`; and Athletes to `manager` and `desk`, and to `back_office` only while the caller holds `medical.clearance.manage`.
2. THE visibility of every action SHALL come from a server flag on the record (`canCheckIn`, `can.decide`, `canApprove` / blocker, `canManageClearances`) or from `useCan` for an entry point, and the server SHALL re-check every write.
3. WHERE a task's module is off in the environment (`MODULE_FLAGS`), THE Mobile App SHALL hide its entry points, and its route SHALL redirect to Coming soon (spec 050 Requirement 10).
4. THE Mobile App SHALL never show a tab or row whose only content is "Open in console".

### Requirement 4: Give managers a today overview

**User Story:** As an owner, admin or branch manager, I want one screen with today's state of the
academy, so that I know what needs me.

#### Acceptance Criteria

1. THE Today tab SHALL show, for the active scope: sessions today (count, live, cancelled), expected and arrived, open approvals, open incidents, unread alerts and overdue invoices, each as a count that opens its list.
2. THE Today tab SHALL build its counts from existing reads (`useFrontDeskToday`, `useOwnerSnapshot`, `useApprovals`, `useAdminIncidents`, `useNotificationCounts`) in wave 1, and from the counts-only `GET /front-desk/attention` (design.md B1) once it exists. THE tab SHALL render numbers only, never a child's name.
3. WHEN a count is zero, THE Today tab SHALL say so in words, not hide the row.
4. THE Today tab SHALL offer pull-to-refresh and SHALL show the last updated time while offline.

### Requirement 5: Decide approvals and expenses

**User Story:** As a manager or finance person, I want to approve or reject requests from my
phone, so that families and staff aren't kept waiting.

#### Acceptance Criteria

1. THE Inbox "Needs action" list SHALL merge the approvals inbox (`useApprovals`: refund, transfer, playing up, discount, document, leave) and, for callers with `expenses.view`, expenses in `submitted` (`useExpenses`).
2. WHEN a member approves or rejects, THE Mobile App SHALL call `useDecideApprovals` or `useDecideExpenses` with an idempotency key, play a confirmation haptic and remove the item.
3. IF the server flag says the member can't decide (`can.decide = false`, or an expense `blocker`), THEN THE Mobile App SHALL show the blocker text and "Open in console" instead of the buttons.
4. THE reject action SHALL require a reason, and THE approve action for an amount above the academy's approval threshold SHALL ask for confirmation, showing the amount via `formatMoney`.
5. THE Mobile App SHALL not offer bulk decisions.

### Requirement 6: Run the door: check-in and pickup

**User Story:** As a front-desk clerk on an iPad, I want to check children in and release them
to the right adult, so that the door runs without a laptop.

#### Acceptance Criteria

1. THE Desk tab SHALL show today's sessions in scope (`useReceptionBoard`) and, per session, the roster with arrived and checked-in states; tapping a child or "Check in all present" SHALL call `useDeskCheckIn`.
2. THE Desk tab SHALL offer a pickup scanner that reads a pickup QR or a 6-digit code (`QrScanner`) and calls `useDeskVerifyPickup`, showing the authorised person's name and photo on success and a blocking full-screen "Don't release" on `blocked`.
3. IF the device can't reach the API, THEN THE pickup scanner SHALL refuse to verify and SHALL show the academy's offline pickup instruction (decisions.md OD-5). A pickup is never queued.
4. WHERE the Check-in Pass is built (wave 3), THE Desk scanner SHALL accept a Check-in Pass and check the child into the session they're rostered on now, asking which one when there are several.
5. THE Desk tab SHALL offer walk-in lookup (`useWalkInLookup`) by name or the last 4+ digits of a guardian's phone.

### Requirement 7: Keep check-in working offline

**User Story:** As a desk clerk, I want check-ins to keep working when the Wi-Fi drops, so that
the queue at the door doesn't stop.

#### Acceptance Criteria

1. WHILE the API is unreachable, THE Desk tab SHALL keep showing the last fetched board for today, marked with its fetch time, and SHALL accept check-ins into the Desk Queue.
2. WHEN connectivity returns, THE Desk Queue SHALL replay entries in order with their original idempotency key and observation time, and THE server SHALL record each check-in exactly once.
3. THE `deskCheckIn` endpoint SHALL accept an optional `observedAt` and store it as the arrival time when it is no more than 12 h in the past and no more than 5 min in the future, else reject with `invalid_argument`.
4. IF the server refuses a replayed entry, THEN THE Desk Queue SHALL move it to Conflicts, show a badge on the Desk tab and offer "Review" (open the session) and "Discard".
5. THE Desk Queue SHALL store only public ids, the stage, the key and the time, never a name; names in the review list SHALL come from the cached board.
6. WHILE the Desk Queue holds unsent entries, THE sign-out and academy-switch actions SHALL warn and offer "Send now" or "Discard and continue".
7. THE cached board SHALL expire at the end of the academy's local day and SHALL be wiped at sign-out.

### Requirement 8: Take a payment and register an athlete

**User Story:** As a desk clerk or a manager, I want to take a walk-in payment and register a
new child, so that families can pay and join at the desk.

#### Acceptance Criteria

1. THE take-payment flow SHALL find the payer (`useAdminPayers`), list their open invoices (`useAdminInvoices`) and record a cash or card-terminal payment against one (`useRecordInvoicePayment`), or sell a product (`useCreateOrder` + `useRecordDeskPayment`).
2. THE take-payment flow SHALL show amounts with `formatMoney`, send integer minor units, require a reference for `card_terminal`, confirm before sending, and never queue offline.
3. WHERE the caller lacks `payments.record_desk`, THE take-payment entry SHALL be hidden.
4. THE register-athlete flow SHALL collect the fields `validateAthleteDraft` requires (name, date of birth, gender, guardian contact, consent), use `useRegistrationOptions` for team and plan choices, and call `useCreateAthlete` with an idempotency key.
5. WHEN registration succeeds, THE flow SHALL offer "Check in now" (when the child is rostered today), "Take payment" and "Open in console".

### Requirement 9: Open everything else in the console

**User Story:** As a staff member, I want any record I can't handle on the phone to open in the
console at the same place, so that I'm not hunting for it.

#### Acceptance Criteria

1. THE `consoleLink(target)` helper SHALL map every Console Target kind to its console path and append `?workspace=<active academy slug>`.
2. THE console path map SHALL be checked in CI against `apps/academorix/console/src/app/router.tsx` (and the spec 051 D1 redirects), failing when a target path doesn't resolve.
3. WHEN a signed-in console session opens a URL whose Workspace Hint names another academy the person belongs to, THE Console SHALL ask "Switch to <academy>?" and switch through `identity.switchTenant`; IF the person isn't a member, THEN THE Console SHALL ignore the hint and open the path in the current academy, without saying whether the academy exists.
4. WHEN signed out, THE Console SHALL keep the target path through sign-in and land on it.
5. THE Mobile App SHALL open console links per decisions.md OD-4 (one-time handoff token, plain link as fallback), and SHALL never put a token in a URL's path or query, nor a name or any personal data anywhere in the URL; the handoff token travels only in the fragment.

### Requirement 10: Notify staff about alerts and approvals

**User Story:** As a manager, I want a push when something needs me, so that I don't have to
keep checking.

#### Acceptance Criteria

1. THE notifications domain SHALL add a `staff` category with the kinds `approval_requested`, `expense_submitted`, `registration_submitted`, `clearance_due` and `incident_reported_staff`, emitted by the owning services to holders of the matching permission in the record's scope.
2. WHEN a Staff Push is tapped, THE Mobile App SHALL switch to the Staff Persona (if the member has it), switch academy if the push names another one the member belongs to, and open the record (spec 050 16.4 routing).
3. THE title and body of every Staff Push, and every safeguarding or emergency push to staff, SHALL contain no child's name, no medical detail and no amount tied to a named person; they say what kind of thing needs attention ("A refund is waiting for you").
4. THE staff category SHALL be mutable per channel in notification preferences, except `incident_reported_staff` and emergency alerts, which follow the safeguarding rules.
5. THE Mobile App SHALL ask for push permission through the priming screen (TASKLIST 5.5) on first entry to the Staff Persona.

### Requirement 11: Keep special-category data safe on a phone

**User Story:** As the academy's data protection lead, I want staff mode to hold no more personal
data than the screen needs, so that a lost phone isn't a breach.

#### Acceptance Criteria

1. THE medical, clearance, injury and incident detail reads used by staff mode SHALL use `gcTime: 0`, SHALL never be persisted, and every medical read SHALL be audited as `record.viewed`.
2. THE record-clearance flow SHALL call `useRecordClearance` only when `canManageClearances` is true, SHALL show status words to non-medical staff and never a diagnosis.
3. WHILE the Staff Persona is active, THE biometric lock (spec 050 Requirement 17) SHALL be on, and on a Shared Desk Device the app SHALL lock after the idle time in decisions.md OD-7.
4. WHILE the app is in the app switcher, THE Mobile App SHALL cover every staff screen that shows a child's details.
5. THE Mobile App SHALL show no safeguarding case, case count or case detail in staff mode.
6. WHEN a member signs out, THE Mobile App SHALL clear the Desk Queue (after Requirement 7.6), the cached board, the staff persona key and the push registration (spec 050 14.2).

### Requirement 12: Measure staff mode without personal data

**User Story:** As the product owner, I want to know which staff tasks are used, so that we know
what to bring to mobile next.

#### Acceptance Criteria

1. THE analytics catalogue SHALL add `staff_task_completed` (`task` enum, `profile` enum, `offline` boolean, `duration_ms` number), `staff_console_handoff` (`target_kind` enum, `from` path) and `desk_queue_replayed` (`sent` number, `conflicts` number).
2. THE persona enums in the catalogue SHALL include `staff`.
3. THE events SHALL carry no person or athlete id, no name and no amount (`redact.ts` refuses them).

### Requirement 13: Pass App Store review

**User Story:** As the release owner, I want the staff mode build approved first time.

#### Acceptance Criteria

1. THE App Review notes SHALL include a staff demo account per Workspace Profile (credentials entered by a human in App Store Connect, never in the repo) and the steps to reach each task.
2. THE camera usage string SHALL name scanning pickup and check-in codes at the academy desk.
3. THE app SHALL take no in-app payment for digital content; desk payments record money taken outside the app for real-world services.
4. WHERE the device is an iPad, THE app SHALL support all orientations (spec 050 2.2) so that the desk layout works in landscape.
5. THE privacy nutrition label SHALL be updated for staff data (staff contact info, children's names on the device for the day).
