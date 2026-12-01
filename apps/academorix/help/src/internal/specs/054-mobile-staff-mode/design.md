# Design Document

## Overview

Staff mode adds a fourth persona, `staff`, to the mobile app. Owners, admins, branch managers,
front desk, finance and medical staff get a short tab set built from the hooks and endpoints that
already exist. Anything the phone doesn't handle opens the same record in the console. Five pieces:

1. **Persona derivation.** `identity.me` adds `"staff"` to `personas` from the caller's grants. The
   app's console-only refusal then applies only to `dsl`, `viewer` and roleless accounts.
2. **Staff tab set** at `/staff`: Today · Desk · Inbox · Athletes · Me. Tabs come from a
   Workspace Profile (manager / desk / back office), and actions come from server flags.
3. **Desk.** Check-in, pickup scanner, walk-in lookup, take payment and register an athlete, laid
   out for an iPad in landscape. Check-in survives a Wi-Fi drop through a persisted mutation queue
   with idempotency keys.
4. **Console handoff.** A typed `consoleLink(target)` with a workspace hint, a CI check against the
   console router, and a console change that honours the hint for a signed-in session.
5. **Staff push.** A new `staff` notification category, routing to the record, no child names in
   any payload.

Nothing here is a second console. The rule for adding a task to staff mode is in § Scope rule.

## Applicable Standards

| Standard | Applies to |
| --- | --- |
| `AGENTS.md` rules 1–10 | hooks only, money in minor units, writes through `use*` with idempotency keys, persona is presentation, native feel, tenant and scope from the session |
| `AGENTS.md` PII table | medical / incident `gcTime: 0`, audited reads, no child name in notifications, pickup photos as storage refs |
| `.claude/rules/not-built-yet.md` | mutation queue with idempotency keys, no sync engine (R16) |
| `.claude/rules/http-conventions.md` | new endpoints: typed, cursor lists, `Idempotency-Key` on writes, `notFound` for cross-tenant |
| `.claude/rules/tenancy.md` | `X-Scope-Path` validated against `grantedPaths`; tenant from `AuthData` only |
| spec 050 Requirements 2, 10, 12, 14, 16, 17 | tablet layout, honest entries, session isolation, push unregister, offline banner + queue, biometric lock |
| spec 051 D1 | console canonical routes and redirects the deep-link map follows |
| App Store Review Guidelines 2.1, 3.1.1, 3.1.3(e), 5.1.1, 5.1.2 | complete app, real-world payments outside IAP, data minimisation |
| WCAG 2.2 AA | labels on every pressable, colour never the only signal (pickup "Don't release") |

## Glossary

Terms are defined in requirements.md § Glossary.

## Decisions

| # | Question | Decision | Why |
| --- | --- | --- | --- |
| D1 | How does a staff member get a mobile persona? | `services/platform/identity/accounts/src/modules/identity/actions/me.action.ts` appends `"staff"` to `personas` when `a.grants` holds a role in `STAFF_MODE_ROLE_KEYS` (new, `packages/figentra/iam/src/academorix/roles.ts`: owner, admin, branch_manager, front_desk, finance, medical) for the active tenant. It is never written to `memberships.personas`. `isConsoleOnly` stays "no personas", so `dsl` and `viewer`-only accounts are still refused. | Derived from grants, so revoking a role removes the view on the next `me`. No migration and no stale flag. The membership column stays what it is today: family, athlete and coach relationships. |
| D2 | One `staff` persona or one per role? | **One** persona, `staff`. The layout inside it comes from the **Workspace Profile**, the set of `manager` / `desk` / `back_office` derived from `me.grants[].role` by `workspaceProfiles(me)` in `apps/academorix/mobile/src/functions/staff.function.ts`. A person with several profiles gets the union of tabs. | The persona switcher stays short (a coach-parent-manager sees three entries, not five). The profile is presentation; actions are server-checked (D4). |
| D3 | Tabs per profile | `Today` (all) · `Desk` (desk) · `Inbox` (all) · `Athletes` (manager, desk; back_office only with `medical.clearance.manage`) · `Me` (all). Managers reach check-in and take payment from Today quick actions, which open the same Desk screens. | The owner's list per role, without giving managers a door screen they rarely need as a tab. |
| D4 | Who decides an action is allowed? | The server, through the flags it already returns: reception board `canCheckIn` and `can.takePayment`, approval `can.decide` / `can.blocker`, expense `canApprove` / `canApproveLarge` / blocker (`services/academorix/money/finance/src/modules/finance/services/present.service.ts:190`), medical `canManageClearances` (`services/academorix/care/medical/src/modules/medical/actions/api.action.ts:493`). `useCan(permission)` only hides **entry points**. | AGENTS.md rule 5. |
| D5 | Today's counts | Wave 1 composes existing reads: `useFrontDeskToday` (sessions, expected, checked in, picked up, payments due), `useOwnerSnapshot` (arrears, attendance, each with an `href`), `useApprovals` (count), `useAdminIncidents` (open count), `useNotificationCounts`. Wave 3 replaces them with one counts-only read `GET /front-desk/attention` (B1) if p95 of the composed screen is over 800 ms on staging. | Ships on endpoints that exist. The aggregate is a measured optimisation, not a guess. |
| D6 | Inbox shape | One screen, three segments: **Needs action** (approvals + submitted expenses, oldest first, SLA badge from `ApprovalKindInfo.slaHours`), **Alerts** (notifications of categories `safeguarding`, `staff`, `account` + `useMyEmergencyAlerts`), **Messages** (existing `app/messages`, module `messages`). Approve and reject are swipe actions plus buttons on the detail sheet. | One badge to watch. Messages reuse the shared routes. |
| D7 | Athlete lookup | `useAdminAthletePage({ q, cursor, limit: 20 })` → `GET /people/athletes?q=` (cursor, `athletes.view`), result rows → a staff athlete sheet: name, photo, teams, today's session state, guardians (call / message), status chips, `medical.status` words. Everything else → "Open in console" (`athlete`). | The endpoint exists and is paged. Spec 051 2.4's global search can replace it later without a screen change. |
| D8 | Desk check-in offline | `apps/academorix/mobile/src/functions/offline-queue.function.ts` (spec 050 16.2) is generalised to named lanes; the `desk.checkIn` lane persists `{ key, eventId, athleteIds[], stage, observedAt, tenantId, userId }` in `expo-sqlite` (new dep). Replay is FIFO per lane on reconnect and on app foreground, with backoff 2 s → 60 s. `deskCheckIn` gains `observedAt` (B2). Server refusals go to Conflicts (spec 050 16.3 screen, extended). The board for today is persisted as the TanStack query cache for `frontDeskKeys.board()` only, through `@tanstack/query-async-storage-persister` over the same SQLite file, with `maxAge` = end of the academy's local day. | A mutation queue, not a sync engine (R16). The server already dedupes on the key and on (event, stage, athlete), so replay after a cache eviction still records once. |
| D9 | What never queues | Pickup verification, payments, registration, approvals, clearances. Each shows "You're offline. Try again when connected" and stays disabled. | Pickup must check single-use codes and blocked people live. Money and identity writes must be confirmed while the person is in front of you. |
| D10 | Pickup at the desk | New `app/staff/desk/pickup.tsx`: the `QrScanner` (as is), then `useDeskVerifyPickup` → result sheet. `ok` shows the authorised person's name + photo (storage ref) + the child, and a "Released" haptic. `blocked` is a full-screen danger state with icon + text "Don't release — call <academy> safeguarding lead" (no colour-only signal), and safety's own alert fires server-side. `unknown` lets the clerk describe the person (`presented.kind = "unknown"`). | Reuses the coach gate scanner and the desk endpoint that already exists. |
| D11 | Check-in Pass (scan to check in) | Wave 3, behind OD-8. The family / athlete app shows a QR containing a signed, 10-minute token from `POST /front-desk/passes/check-in` (B3). The desk posts the token to `POST /front-desk/check-in/scan` (B3), which resolves the athlete, finds the sessions they're rostered on within ±60 min and either checks in (one) or returns the choice (several). The QR carries no athlete id and no name. | A printed athlete id would let anyone check a child in. A signed, short-lived token can't be forged or replayed after the day. |
| D12 | Console handoff | `apps/academorix/mobile/src/functions/console-url.function.ts` gains `consoleLink(target: ConsoleTarget)`, `ConsoleTarget` = `{ kind: "athlete" \| "invoice" \| "order" \| "expense" \| "incident" \| "registration" \| "approval" \| "event" \| "medical" \| "family" \| "refund" \| "transfer"; id }` mapped in `CONSOLE_PATHS` (below), plus `?workspace=<slug>` from the active tenant's membership. `apps/academorix/mobile/scripts/check-console-paths.mjs` resolves every pattern against `apps/academorix/console/src/app/router.tsx`. The console gets `useWorkspaceHintSwitch()` in the signed-in shell (B7). The mobile app opens the link in the system browser by default (OD-4). | One map, checked in CI, so a console route move (spec 051 D1) can't break the phone silently. |
| D13 | Shared desk iPad | When OD-7 says yes: Settings → "This is a shared desk device" (staff persona only) shortens the biometric relock to the OD-7 idle time, hides Me → personal screens behind a re-auth, and makes sign-out the default end-of-shift action. It is stored on the device only. | Front desks share one iPad. The lock has to protect pickup photos and guardian phone numbers between shifts. |
| D14 | Payments | Desk payment records money taken outside the app: `cash` or `card_terminal` with a terminal reference (`services/academorix/money/commerce/src/modules/commerce/actions/api-admin.action.ts:484`). No card is entered in the app. Card-present on the phone (Tap to Pay on iPhone / Stripe Terminal) is OD-6, a later spec. | Keeps App Store review simple (3.1.3(e)) and keeps PCI scope out of the app. |

## Scope rule

A task comes to staff mode only when all three hold: (1) staff do it away from a desk or at the
door, (2) it takes one record and at most one decision, (3) an endpoint with a server-side
permission flag exists, or the gap is small enough to be listed in § Missing backend. Everything
else is "Open in console". Lists with bulk actions, settings, reports, payroll, CRM pipelines,
imports, Studio and safeguarding cases stay in the console.

## Architecture

```mermaid
flowchart LR
  subgraph Mobile["apps/academorix/mobile"]
    S[session.tsx<br/>persona: staff] --> T["/staff tab set<br/>Today · Desk · Inbox · Athletes · Me"]
    T --> H["@academorix/api/react hooks"]
    T --> Q["offline-queue.ts<br/>lane desk.checkIn (expo-sqlite)"]
    Q --> H
    T --> L["consoleLink(target)<br/>?workspace=slug"]
    P[push.ts + routing] --> T
  end
  subgraph Backend["services (one Encore app)"]
    I[identity.me<br/>+ staff persona] 
    FD[front-desk<br/>board · check-in + observedAt · pickup · approvals · today]
    FI[finance<br/>expenses · decide]
    MD[medical<br/>roster · clearances]
    CM[commerce<br/>payers · invoices · desk payment]
    SF[safety<br/>incidents · emergency]
    PE[people<br/>athletes ?q · create]
    N[notifications<br/>staff category · Expo push]
  end
  H --> I & FD & FI & MD & CM & SF & PE & N
  FD & FI & SF & PE & MD -- intents --> N
  N -- push (no child names) --> P
  L --> C["apps/academorix/console<br/>useWorkspaceHintSwitch"]
```

### Persona flow

```mermaid
sequenceDiagram
  participant App as Mobile App
  participant Id as identity.me
  App->>Id: GET /identity/me
  Id-->>App: personas [coach, family, staff], grants, consoleRole
  App->>App: isConsoleOnly? no → pick persona (OD-2 rule, remembered per academy)
  App->>App: persona = staff → workspaceProfiles(me) = {manager, desk}
  App->>App: /staff tabs: Today · Desk · Inbox · Athletes · Me
  Note over App: actions shown from server flags; every write re-checked
```

### Offline check-in

```mermaid
sequenceDiagram
  participant Desk as Desk screen
  participant Q as desk.checkIn lane
  participant API as POST /front-desk/check-in
  Desk->>Q: enqueue {key, eventId, athleteIds, stage, observedAt}
  Desk->>Desk: optimistic "Checked in · pending" on the cached board
  loop on reconnect / foreground
    Q->>API: replay (Idempotency-Key = key, observedAt)
    alt 200
      API-->>Q: session row → drop entry, update board
    else 4xx refusal
      API-->>Q: failed_precondition / invalid_argument / not_found / permission_denied
      Q->>Q: move to Conflicts (badge on Desk)
    else network / 5xx
      Q->>Q: keep, backoff 2 s → 60 s
    end
  end
```

## Components

### File map

```text
packages/academorix/domain/src/core/people/people.ts                Persona += "staff"
packages/academorix/domain/src/core/comms/notifications.ts         category "staff" + kinds (B5)
packages/figentra/iam/src/academorix/roles.ts         STAFF_MODE_ROLE_KEYS
packages/figentra/identity/src/core/policy.ts         (unchanged rule; tests for staff)
packages/figentra/analytics/src/core/events.ts        staff events, persona enum += staff
services/platform/identity/accounts/src/modules/identity/actions/me.action.ts                      staffPersona(grants) (D1)
apps/academorix/mobile/src/functions/persona.function.ts                   PERSONAS.staff → /staff
apps/academorix/mobile/src/functions/staff.function.ts                     workspaceProfiles(me), staffTabs(profiles, can, modules)
apps/academorix/mobile/src/functions/console-url.function.ts               ConsoleTarget, CONSOLE_PATHS, consoleLink()
apps/academorix/mobile/src/functions/offline-queue.function.ts       lanes (spec 050 16.2, generalised), desk.checkIn lane
apps/academorix/mobile/src/app/staff/_layout.tsx            NativeTabs (sidebarAdaptable)
apps/academorix/mobile/src/app/staff/(today)/index.tsx      Today
apps/academorix/mobile/src/app/staff/(desk)/index.tsx       Desk board (master/detail on expanded)
apps/academorix/mobile/src/app/staff/(desk)/[eventId].tsx   session roster check-in (compact push)
apps/academorix/mobile/src/app/staff/desk/pickup.tsx        pickup scanner + result (formSheet / fullScreen)
apps/academorix/mobile/src/app/staff/desk/walk-in.tsx       walk-in lookup
apps/academorix/mobile/src/app/staff/pay/index.tsx          take payment (formSheet)
apps/academorix/mobile/src/app/staff/register.tsx           register athlete (formSheet, stepper)
apps/academorix/mobile/src/app/staff/(inbox)/index.tsx      Inbox (segments)
apps/academorix/mobile/src/app/staff/(inbox)/approval/[id].tsx   approval detail sheet
apps/academorix/mobile/src/app/staff/(inbox)/expense/[id].tsx    expense detail sheet
apps/academorix/mobile/src/app/staff/(athletes)/index.tsx   lookup
apps/academorix/mobile/src/app/staff/(athletes)/[id].tsx    staff athlete sheet
apps/academorix/mobile/src/app/staff/incidents/index.tsx    admin incident list
apps/academorix/mobile/src/app/staff/clearance/[athleteId].tsx  record clearance (medical)
apps/academorix/mobile/src/app/staff/(me)/index.tsx         Me (profile, persona switch, shared-device, tours)
apps/academorix/mobile/src/components/staff/*             OpenInConsoleRow, CountRow, DecisionBar, PendingChip
apps/academorix/mobile/scripts/check-console-paths.mjs  D12 CI check
apps/academorix/console/src/components/workspace-hint-switch/workspace-hint-switch.tsx   B7
```

### Screen inventory

Status: **E** the endpoint and hook exist and are wired (`packages/academorix/api/src/http/routes*.ts`) ·
**E/off** they exist but the module is `pilot: false` in staging and production · **N** new
(see § Missing backend). Every row also has "Open in console" for its record unless noted.

| Screen | Profile | Reads (hook → endpoint) | Writes (hook → endpoint) | Server flag | Module | Status |
| --- | --- | --- | --- | --- | --- | --- |
| Today | all | `useFrontDeskToday` → `GET /front-desk/today`; `useOwnerSnapshot` → `GET /reports/snapshot`; `useApprovals` → `GET /front-desk/approvals`; `useAdminIncidents` → `GET /safety/admin/incidents`; `useNotificationCounts` → `GET /notifications/counts` | — | `paymentsDue` null without `can.takePayment` | frontDesk (off), incidents | E/off; B1 later |
| Today → quick actions | manager, desk | — | open Desk / Take payment / Register | `useCan("reception.checkin")`, `useCan("payments.record_desk")`, `useCan("athletes.create")` | — | E |
| Desk board | desk (+ manager via Today) | `useReceptionBoard` → `GET /front-desk/board` | — | `sessions[].canCheckIn`, `can.takePayment` | frontDesk (off) | E/off |
| Session check-in | desk | board row | `useDeskCheckIn` → `POST /front-desk/check-in` (+ queue) | `canCheckIn` | frontDesk | E; `observedAt` **N (B2)** |
| Pickup scanner | desk | — | `useDeskVerifyPickup` → `POST /front-desk/pickup` | server `blocked` result | frontDesk, pickup | E (no mobile screen yet) |
| Walk-in lookup | desk | `useWalkInLookup` → `GET /front-desk/walk-in` (`reception.use`) | — | — | frontDesk | E |
| Scan to check in (pass) | desk | — | `POST /front-desk/check-in/scan` | — | frontDesk | **N (B3)** |
| Check-in pass (family / athlete app) | family, athlete | `POST /front-desk/passes/check-in` | — | own child / self | frontDesk | **N (B3)** |
| Take payment: find payer | manager, desk | `useAdminPayers` → `GET /commerce/admin/payers` (unpaged, no search) | — | — | payments | E; search + paging **N (B4)** |
| Take payment: open invoices | manager, desk | `useAdminInvoices` → `GET /commerce/admin/invoices?status=` (no payer filter) | `useRecordInvoicePayment` → `POST /commerce/admin/invoices/:id/payments` | — | invoices | E; `payerId` filter **N (B4)** |
| Take payment: sell product | manager, desk | `useAdminProducts` → `GET /commerce/admin/products`; `useOrderQuote` | `useCreateOrder` → `POST /commerce/admin/orders`; `useRecordDeskPayment` → `POST /commerce/admin/orders/:id/desk-payment` (`cash` · `card_terminal`) | `payments.record_desk` server check | payments | E |
| Register athlete | desk, manager | `useRegistrationOptions` → `GET /people/registration-options` | `useCreateAthlete` → `POST /people/athletes` (idempotent, `validateAthleteDraft`) | `athletes.create` server check | athletes | E |
| Inbox · Needs action (approvals) | manager, finance | `useApprovals` → `GET /front-desk/approvals` | `useDecideApprovals` → `POST /front-desk/approvals/decide` | `can.decide`, `can.blocker` | frontDesk (off) | E/off |
| Inbox · Needs action (expenses) | manager (`expenses.view`), finance | `useExpenses({ status: "submitted" })` → `GET /finance/expenses` | `useDecideExpenses` → `POST /finance/expenses/decide` | `canApprove`, `canApproveLarge`, blocker | expenses (off) | E/off |
| Inbox · Alerts | all | `useNotifications` → `GET /notifications`; `useMyEmergencyAlerts` → `GET /safety/alerts/mine` | `useMarkNotifications`, `useActOnNotification` → `POST /notifications/:id/act`; `useAcknowledgeEmergency` | — | announcements, emergency | E; `staff` kinds **N (B5)** |
| Inbox · Messages | manager, desk, medical | `useMessageInbox` → `GET /messages` (existing `app/messages/*`) | `useSendMessage`, `useStartThread` | thread membership | messages (off) | E/off |
| Athlete lookup | manager, desk, medical | `useAdminAthletePage` → `GET /people/athletes?q=&cursor=` | — | `athletes.view` | athletes | E |
| Staff athlete sheet | manager, desk, medical | `useAdminAthlete` → `GET /people/athletes/:id`; `useTeamMedicalStatus` (status words) | — | — | athletes, medical | E |
| Incidents (list) | manager | `useAdminIncidents` → `GET /safety/admin/incidents` | — | `safety.manage` | incidents | E |
| Incident detail | manager | `useIncident` → `GET /safety/incidents/:id` (`gcTime: 0` **N (B6)**) | `useAdvanceRtp`, `useRecordRtpClearance` → `PUT /safety/incidents/:id/clearance` | server | incidents | E |
| Report incident | manager, desk | — | `useReportIncident` → `POST /safety/incidents` (existing `app/safety/report-incident.tsx`) | server | incidents | E |
| Medical roster | medical | `useMedicalRoster` → `GET /medical/roster` (`gcTime: 0`) | — | `canManageClearances` | medical | E |
| Record clearance | medical | `useMedicalProfile` → `GET /medical/profiles/:athleteId` (`gcTime: 0`, audited) | `useRecordClearance` → `POST /medical/clearances` (idempotent) | `canManageClearances` | medicalRecords (off) | E/off |
| Me | all | `useMe`, `useNotificationPreferences` | `useUpdateNotificationPreferences`, `useRegisterPushDevice` | — | — | E |
| Persona switch | multi-role | `me.personas` | `setPersona` (device) | — | — | E (+ `staff`) |
| Scope switch | all | `useTenancy`, `resolveActiveScope` | device storage | grants | structure | E |

### Console path map (`CONSOLE_PATHS`)

Today's console paths (`apps/academorix/console/src/app/router.tsx`). Spec 051 D1 moves domains to canonical
prefixes with redirects, so the map is checked in CI (D12) and updated in the same PR as a move.

| Target kind | Console path |
| --- | --- |
| athlete | `/people/athletes/:id` |
| family | `/people/guardians/:id` (household) |
| invoice | `/finance/invoices?invoice=:id` (no invoice detail route today, B8) |
| order | `/commerce/orders/:id` |
| refund | `/commerce/refunds?refund=:id` (no detail route today, B8) |
| expense | `/finance/expenses/:id` |
| incident | `/health/incidents/:id` |
| medical | `/health/medical?athlete=:id` |
| registration | `/enrollment/registrations/:id` |
| approval | `/front-desk/approvals?id=:id` (query honoured: B8) |
| transfer | `/people/athletes/:id/transfer` |
| event | `/schedule/events/:id` |

Paths marked with a query form are verified in task 9.2. Where the console has no record route,
the check fails and the task adds one (console-builder) or points to the list with a filter.

### Tablet desk layout

- `app.json`: iPad supports all orientations (spec 050 2.2). Phones stay portrait.
- Desk on `expanded` (≥ 900 pt): three columns. Sessions list (left, 320 pt) · roster grid of
  child tiles (photo, first name, last initial, state chip with icon + word) · action rail (scan
  pickup, walk-in, take payment, register, queue status). On `medium`: two columns, with the rail
  as a toolbar. On `compact`: list → push roster, and the actions in the header menu.
- Tiles are at least 88 × 88 pt, and one tap checks in with a haptic. Long-press opens the child
  sheet. "Check in all present" sits in the roster header behind a confirm.
- The queue status sits in the rail: "All sent" / "3 waiting to send" / "1 needs review" (icon +
  word + count).
- Landscape keyboard: walk-in search keeps the roster visible (sheet `detents: [0.5, 1]`).
- iPad Split View ⅓ falls back to the compact layout (width class, never device type).

### Offline queue (D8)

- Storage: `expo-sqlite` database `academorix-queue.db`, table
  `queue(lane, key PK, tenant_id, user_id, payload_json, observed_at, attempts, state, error_code, created_at)`.
  `state` is `pending`, `sending` or `conflict`. Payload is ids + stage only (Requirement 7.5).
- The lane API is `enqueue(lane, payload)`, `pending(lane)`, `conflicts(lane)`, `discard(key)` and
  `flush()`, with `useQueueStatus(lane)` for UI.
- Triggers: NetInfo "reachable", AppState "active", and a manual "Send now".
- Classification: a 2xx drops the entry. `aborted`, `failed_precondition`, `invalid_argument`,
  `not_found` and `permission_denied` go to conflict. `unavailable`, network errors and 5xx stay
  pending with backoff. A 401 pauses the lane until sign-in.
- The queue is scoped by tenant and user. An entry is only replayed for the same session identity,
  and switching academy pauses the other academy's lane.
- Board cache: persisted only for `frontDeskKeys.board(today)`, `maxAge` until local midnight of
  the academy timezone, wiped at sign-out by `session-reset.ts`.

### Push (Requirement 10)

- B5 adds `staff: { approval_requested: { approvalId, kind }, expense_submitted: { expenseId }, registration_submitted: { registrationId }, clearance_due: { athleteId, clearanceId }, incident_reported_staff: { incidentId } }`.
  Payload ids are opaque public ids. Templates in `services/platform/notifications/src/modules/notifications/functions/templates.function.ts` use
  kind-only copy ("A refund is waiting for your decision", "An incident was reported at
  <branch label>").
- Recipients are resolved by the emitting service from grants with the permission in the record's
  scope (`approvals.view` + decide permission, `expenses.approve`, `registrations.review`,
  `medical.clearance.manage`, `safety.manage`). The resolution is a server call to `iam`; it's
  never computed in the app.
- Routing: `+native-intent.tsx` / spec 050 16.4 resolves `{category, kind, ids, tenantId}` to a
  staff route, switches persona to `staff` and, when `tenantId` ≠ active, switches academy through
  `useSwitchTenant` (membership-checked; a miss opens the inbox).
- Interruption level: safeguarding and emergency use iOS `time-sensitive`. Critical alerts are
  OD-9.

### App Store

- Same binary, same bundle id (`app.academorix.mobile`). Staff mode needs sign-in with a staff
  role, so the review notes list one demo account per profile, which a human enters in App Store
  Connect (Requirement 13.1).
- Camera string (`app.json` expo-camera `cameraPermission`): "Academorix uses the camera to scan
  pickup and check-in codes at the academy desk, and to take photos of the people collecting your
  child."
- Payments: desk payments record cash or card-terminal money for real-world services (3.1.3(e)).
  There's no card entry and no digital goods.
- Privacy label: adds "Contact info (staff)", and "Other user content: names of children in the
  academy, stored on the device for the current day (desk)".
- iPad: all orientations; `UIRequiresFullScreen` stays false (Split View works through width
  classes).
- Account deletion (spec 050 Requirement 16) applies to staff accounts too. For an academy owner
  the identity service refuses with "Transfer ownership in the console first" and offers the link.

### Security

| Data | Where on the phone | Rule |
| --- | --- | --- |
| Today's board (child names, photo refs, stages) | SQLite query-cache persist, day TTL | wiped at sign-out and at local midnight; no medical, no guardian phone |
| Desk Queue | SQLite | public ids + stage + time only; sign-out warns while non-empty |
| Approvals / expenses (requester names, amounts) | memory (TanStack default gc) | not persisted |
| Medical profile, clearance, incident detail | memory, `gcTime: 0` | audited reads (`record.viewed`); privacy cover in app switcher |
| Pickup person photo | memory (signed URL, storage ref) | never written to the image disk cache (`cachePolicy: "memory"`) |
| Safeguarding cases | — | not in staff mode at all |
| Push payloads | OS notification centre | kind-only copy, opaque ids |
| Console links | system browser history | path + `?workspace=slug` only; no token, no name |

Shared device: D13. Biometric lock is required in the staff persona (Requirement 11.3), and the
toggle is locked on.

### Analytics

`staff_task_completed { task: check_in | pickup_verified | pickup_blocked | payment_recorded | athlete_registered | approval_decided | expense_decided | clearance_recorded | incident_reported, profile: manager | desk | back_office, offline: boolean, duration_ms }`;
`staff_console_handoff { target_kind, from: path }`;
`desk_queue_replayed { sent, conflicts }`; `screen_view` with staff paths (ids become `:id`).
The persona enums gain `staff`. No person ids, names or amounts. `redact.ts` tests cover the new
events.

## Missing backend

| # | Gap | Service | Shape | Needed by |
| --- | --- | --- | --- | --- |
| B0 | `"staff"` persona derivation | identity (+ iam key list) | `staffPersona(grants)` in `me.ts`; `STAFF_MODE_ROLE_KEYS`; unit + isolation test that a `dsl`-only caller gets none | Req 1 |
| B1 | Counts-only attention read (optional, D5) | front-desk | `GET /front-desk/attention` → `{ sessions, live, cancelled, expected, arrived, approvalsWaiting, expensesWaiting, incidentsOpen, invoicesOverdue }` for the active scope; calls finance and safety through `~encore/clients` (counts endpoints there, B1a/B1b) | Req 4 (wave 3) |
| B2 | `observedAt` on desk check-in | front-desk (+ safety `advanceSession`) | optional ISO; bounds 12 h past / 5 min future; stored as `recordedAt` and passed to safety's timeline `at` | Req 7.3 |
| B3 | Check-in Pass | front-desk | `POST /front-desk/passes/check-in` (guardian / athlete, own child) → `{ token, expiresAt }` (HMAC, `secret("CheckInPassKey")`, 10 min) · `POST /front-desk/check-in/scan` (`reception.checkin`, idempotent) → checked-in session or `{ choose: sessions[] }` | Req 6.4 (wave 3, OD-8) |
| B4 | Payer search + invoice payer filter | commerce | `GET /commerce/admin/payers?q=&cursor=&limit=` (paged, name / phone last 4) · `GET /commerce/admin/invoices?payerId=&status=open` | Req 8.1 |
| B5 | `staff` notification category + emitters | notifications (domain), front-desk (approval requested), finance (expense submitted), people (registration submitted), medical (clearance due cron), safety (incident reported to `safety.manage`) | kinds in § Push; kind-only templates; preferences row | Req 10 |
| B6 | `gcTime: 0` on `useIncident` / `useAdminIncidents` detail | packages/academorix/api | hook option, test | Req 11.1 |
| B7 | Console honours the workspace hint for a signed-in session | apps/academorix/console | `useWorkspaceHintSwitch()` in the shell: hint slug ≠ active → membership check → confirm → `switchTenant` → strip the param; non-member → ignore silently | Req 9.3 |
| B8 | Console record routes the map points at | apps/academorix/console | invoice and refund open their drawer from `?invoice=` / `?refund=`; approvals `?id=` and schedule `?event=` open the record | Req 9.2 |
| B9 | Owner deletion refusal message | identity | "transfer ownership first" reason + console target | App Store (13) |

Every new endpoint follows `http-conventions.md`: typed, `auth: true`, `Idempotency-Key` on
writes, cross-tenant misses are `notFound`, cursor lists. Tests are in each service, plus an
isolation test for B1, B3 and B4 (tenant B gets zero rows or 404).

## Data Model

There are no new tables except B3: `checkin_pass_uses(tenant_id, token_hash, athlete_id, used_at)`
(RLS ENABLE + FORCE, `scopedTable()`). It records used pass hashes for audit; reuse within the
token's life is allowed (siblings at different sessions). Its retention is 30 days. The mobile
SQLite queue is on the device only.

## Correctness Properties

1. **Staff persona iff staff role.** For every `me` response, `"staff" ∈ personas ⇔ grants ∩ STAFF_MODE_ROLE_KEYS ≠ ∅` in the active tenant. _Validates: 1.1, 1.2, 1.3_
2. **Unchanged personas.** For callers without a Staff Mode Role, `me.personas` is identical before and after B0. _Validates: 1.5_
3. **Tabs from profile, actions from server.** For every staff screen, an action control renders only if its record's server flag is true; tab visibility is a pure function `staffTabs(profiles, can, modules)`, unit-tested over all role combinations. _Validates: 3.1, 3.2, 5.3_
4. **Exactly once.** For any sequence of enqueue, kill app, reconnect and replay (including a replay after the idempotency cache evicts the key), the number of `deskArrival` rows per (event, stage, athlete) is 1. _Validates: 7.2_
5. **Observation time honoured and bounded.** `recordedAt = observedAt` when it's within [now − 12 h, now + 5 min], else the request is refused. _Validates: 7.3_
6. **No offline pickup, no offline money.** With the API unreachable, `useDeskVerifyPickup`, `useRecordInvoicePayment`, `useRecordDeskPayment`, `useCreateAthlete`, `useDecide*` and `useRecordClearance` are never called and never enqueued. _Validates: 6.3, 8.2_
7. **Queue holds no names.** Every persisted queue payload validates against a schema of ids, stage and time only. _Validates: 7.5_
8. **Every console target resolves.** For every `ConsoleTarget` kind, `CONSOLE_PATHS[kind]` matches a route (or redirect) in the console router. _Validates: 9.1, 9.2_
9. **Hint never leaks.** For a slug the person isn't a member of, the console's behaviour is identical to no hint. _Validates: 9.3_
10. **No child name in a push.** For every `staff`, `safeguarding` and emergency template rendered with seeded data, the title and body contain no athlete first or last name and no medical term from the medical vocabulary. _Validates: 10.3_
11. **Special-category never persisted.** After visiting every staff special-category screen and backgrounding the app, the persisted query cache and the image disk cache contain none of their keys or images. _Validates: 11.1, 11.4_
12. **Sign-out clears staff state.** After sign-out, the queue (post-warning), the board cache, the persona key and the push registration are gone. _Validates: 11.6, 7.6_

## Error Handling

| Situation | Behaviour |
| --- | --- |
| Device offline / API unreachable | spec 050 banner. Desk check-in queues. Every other write is disabled with "You're offline". Reads show the cache with "Updated hh:mm" |
| `permission_denied` on a write | toast with the server message; refetch the record (its flag likely changed) |
| `not_found` on a deep link or push | "This item isn't available" with Inbox / Today; no detail about why |
| `aborted` (stale) | "Reload" per AGENTS.md rule 4 |
| Queue conflict | moved to Conflicts with the server message; Review / Discard |
| Pickup `blocked` | full-screen danger state; there is no way to release from the app; safety alerts server-side |
| Console link can't open | copy-link fallback sheet |
| Push for an academy the person left | switch is refused (membership check) → open Inbox |

## Testing Strategy

- **Unit** (vitest): `staffPersona`, `workspaceProfiles`, `staffTabs` over the 2⁶ Staff Mode Role
  combinations × module flags; `consoleLink`; queue classification and backoff;
  `observedAt` bounds; redact tests for the new analytics events.
- **Service** (`encore test`): B0 (persona per role, `dsl` / `viewer` none); B2 (bounds,
  replay after eviction = one row); B3 (token expiry, wrong tenant 404, sibling choice); B4 paging
  + isolation; B5 template property 10 + recipient resolution by scope.
- **Console** (Playwright): B7 hint switch (member → confirm → switched; non-member → ignored);
  `check-console-paths` in `pnpm verify`.
- **Maestro journeys** (spec 050 harness, seeded personas, `-e DEMO_PASSWORD`):
  S1 owner: push → approve refund; S2 desk iPad landscape: check in 5, airplane mode, check in 5,
  reconnect, all 10 recorded once; S3 desk pickup: code ok / unknown / blocked; S4 desk: register
  athlete → take cash payment; S5 finance: approve expense; S6 medical: record clearance
  (fixture env with `medicalRecords` on); S7 multi-role: coach → staff → family switch; S8
  sign-out with a pending queue warns.
- **Device checklist** (human): physical iPad at a desk with Wi-Fi toggled, camera scan in
  real light, a push on a locked phone showing no child name, the shared-device relock.
- **Seed**: add front-desk, finance and medical demo staff to `services/platform/identity/tenancy/src/database/seeders/dev-seed-world.seeder.ts`
  and `apps/academorix/help/src/internal/standards/demo-accounts.md` (no passwords in the file).

## Open Questions

See [decisions.md](decisions.md). Implementation of each wave waits on the decisions listed in
its `cbc6fc6270:docs/history/REMAINING-TASKS.md` row (15.10, 15.12, 15.50).
