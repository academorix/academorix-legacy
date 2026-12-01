# Design Document

## Overview

Spec 050 turns "test every piece of the mobile app on phone and tablet" into three artefacts and
one pipeline:

1. **Route inventory** — the 102 routes of `apps/academorix/mobile/src/app`, by persona, with the hooks each
   reads and writes, its module flag, the states its code handles and its deep link. Generated
   from the source by `apps/academorix/mobile/scripts/check-route-inventory.mjs` (task 1.1) so it cannot
   drift.
2. **Test matrix** — every route × device class × locale × theme × text size × VoiceOver, each
   cell `A` (automated), `A¹` (automated "Coming soon" redirect only, the module is off in
   staging/production), `M` (manual, Device Checklist) or `–` (not applicable).
3. **Fix list** — every known defect as a requirement (Requirements 10–19) and a task with
   acceptance criteria and its verifying test.
4. **Pipeline** — Maestro journeys + screenshot baselines + Playwright API contract specs,
   running on EAS simulators (`apps/academorix/mobile/.eas/workflows/e2e.yml`) with a GitHub `macos-15`
   fallback, gating `production.yml`.

The design keeps the existing conventions: flows in `apps/academorix/mobile/__tests__/maestro/journeys/`, shared
steps in `apps/academorix/mobile/__tests__/maestro/subflows/`, the password only from `-e DEMO_PASSWORD`, the real
backend only (`apps/academorix/help/src/internal/runbooks/testing.md`).

## Applicable Standards

| Standard                                            | Applies to                                                                                               |
| --------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `AGENTS.md` rules 1, 5, 6, 7, 10                    | hooks only, persona is presentation, accessible labels, native feel, tenant from session                 |
| `.agents/rules/secrets.md`                          | no password, key or token in a flow, baseline, log or CI variable — `DEMO_PASSWORD` from Infisical `/ci` |
| WCAG 2.2 AA (`apps/academorix/help/src/internal/runbooks/testing.md` "What a pass means") | contrast, labels, focus order, no colour-only signal                                                     |
| App Store Review Guidelines 5.1.1(v), 4.8, 2.1      | account deletion, Sign in with Apple parity, complete app (no dead ends)                                 |
| `apps/academorix/help/src/internal/runbooks/mobile-release.md`                            | EAS profiles, environments, AASA                                                                         |

## Glossary

Terms are defined in requirements.md § Glossary. Matrix codes: **A** automated in CI, **A¹**
automated only as "this deep link lands on Coming soon", **M** manual on the Device Checklist,
**–** not applicable.

## Architecture

```mermaid
flowchart LR
  subgraph Source
    R[apps/academorix/mobile/src/app routes] --> INV[check-route-inventory.mjs]
    L[packages/figentra/i18n catalogues] --> I18N[check-i18n-literals.mjs]
  end
  subgraph Backend
    ENC[encore run + seed:dev] --- STG[staging + seed-env.sh]
  end
  subgraph Suites
    MAE[Maestro journeys J1–J6, E1–E4, sweep] --> SHOT[screenshots]
    SHOT --> CMP[compare-screenshots.mjs vs baselines]
    PW[apps/academorix/journeys/src/__tests__/mobile-contract Playwright] --> ENC
    MAE --> ENC
  end
  subgraph CI
    EAS[.eas/workflows/e2e.yml: build e2e simulator → maestro iPhone + iPad] --> MAE
    GH[.github/workflows/mobile-e2e.yml macos-15 fallback] --> MAE
    PROD[production.yml] -.needs green e2e.-> EAS
  end
  INV --> CIc[verify.yml]
  I18N --> CIc
```

### Journey map

```mermaid
flowchart TD
  S[launch-live / sign-in-live or sign-in-email] --> OB{onboarding auto-open?}
  OB -- yes --> FL[tap onboarding.finishLater]
  OB -- no --> HOME
  FL --> HOME[persona root]
  HOME --> J1[J1 family home → RSVP → schedule → progress → payments → invoice]
  HOME --> J2[J2 family safety → pickup → issue code → code sheet → cancel]
  HOME --> J3[J3 coach today → register → submit → event → session safety → verify pickup]
  HOME --> J4[J4 athlete home → progress → goals → propose sheet]
  HOME --> J5[J5 Sara → sign out → Zain → assert no Sara data → sign out]
  HOME --> J6[J6 settings → العربية → restart → RTL asserts → English]
  J1 & J2 & J3 & J4 & J6 --> OUT[sign-out-persona]
```

## Components

### Route inventory

Generated, then hand-annotated purposes. "States handled in code": `L/Err/404` = the route uses
`QueryState` (skeleton, "Couldn't load" + retry, `not_found`, `not available`); `Empty` = an
`<Empty>` state exists; `PTR` = pull-to-refresh via `<Screen onRefresh>`; `useCan` = presentation
gate on a permission. **No route handles offline explicitly** (only the global banner) and
**permission-denied** is shown as "Not found" by `QueryState` (server answers `not_found` for a
cross-tenant or unauthorised read, by design). Writes are the mutation hooks; every one adds an
idempotency key (`AGENTS.md` rule 4). "(sheet)" = native formSheet / modal. "(off)" = the module
is off in staging and production, so the route redirects to Coming soon.

Deep links: scheme `academorix://<path>` (`app.json` `scheme`); universal links
`https://academorix.com/s/*` and `/ar/s/*` (folded onto `/s/[token]` by `+native-intent.tsx`);
`academorix://support/enter?token=…` (operator); the Footbar OAuth callback returns to
`academorix://footbar/connect/<athleteId>`. A protected route opened while signed out is
replaced by sign-in; **the target is not resumed after sign-in today** (Requirement 18.3).

#### Entry & auth (signed out) (6)

| Route                      | Purpose                                                                   | Data (read hooks) | Module flag | Writes (mutation hooks) | States handled in code | Deep link                      |
| -------------------------- | ------------------------------------------------------------------------- | ----------------- | ----------- | ----------------------- | ---------------------- | ------------------------------ |
| `/coming-soon`             | The one screen for a route whose module is off                            | —                 | —           | —                       | —                      | `academorix://coming-soon`     |
| `/forgot-password` (sheet) | Request a reset link (same answer for every address)                      | —                 | —           | RequestPasswordReset    | —                      | `academorix://forgot-password` |
| `/`                        | Router: signed out → sign-in; journey due → onboarding; else persona root | OnboardingSummary | —           | —                       | L?                     | `academorix://`                |
| `/s/[token]`               | Public share snapshot via universal link (signed in or not)               | PublicShare       | —           | —                       | L/Err/404 Empty PTR    | `academorix://s/[token]`       |
| `/sign-in`                 | Email + password (Better Auth), two-factor step, dev demo-account list    | DemoAccounts      | —           | —                       | L?                     | `academorix://sign-in`         |
| `/support/enter`           | Operator-signed support session deep link (spec 046)                      | —                 | —           | —                       | —                      | `academorix://support/enter`   |

#### Coach (13)

| Route                           | Purpose                                                                   | Data (read hooks)                                                                         | Module flag      | Writes (mutation hooks) | States handled in code     | Deep link                           |
| ------------------------------- | ------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- | ---------------- | ----------------------- | -------------------------- | ----------------------------------- |
| `/attendance/[eventId]` (sheet) | Register: mark present/absent/late, submit (opens 30 min before)          | Attendance, Event, Team                                                                   | attendance       | SaveAttendance          | L/Err/404 Empty PTR        | `academorix://attendance/[eventId]` |
| `/coach/me`                     | Me: profile, teams, inbox, documents, settings, sign out                  | Family, MessageInbox, MyDocuments, MyTeams, OnboardingSummary, SampleData, TenantContext  | —                | MarketingOverview       | L/Err/404 Empty PTR        | `academorix://coach/me` (tab)       |
| `/coach/notes`                  | Notes tab — static empty placeholder, no read model                       | —                                                                                         | —                | —                       | — Empty                    | `academorix://coach/notes` (tab)    |
| `/coach/plans`                  | Studio plans, boards, lineups (tablet master/detail)                      | StudioBoards, StudioLineups, StudioPlan, StudioPlans                                      | studio **(off)** | —                       | L/Err/404 Empty PTR        | `academorix://coach/plans` (tab)    |
| `/coach/roster`                 | Teams list; tablet master/detail with team detail                         | MyTeams, Team, TeamGoals, TeamLoad                                                        | —                | —                       | L/Err/404 Empty PTR        | `academorix://coach/roster` (tab)   |
| `/coach`                        | Today: now/next session, attendance CTA, safety, fixtures, owner snapshot | CoachToday, Event, EventLoad, Fixtures, NotificationCounts, OwnerSnapshot, ReceptionBoard | —                | CancelEvent, ChaseRsvps | L/Err/404 Empty PTR useCan | `academorix://coach` (tab)          |
| `/coach/schedule`               | Two-week agenda, day strip, team filter, conflicts                        | Events, MyTeams                                                                           | —                | —                       | L/Err/404 Empty PTR        | `academorix://coach/schedule` (tab) |
| `/goals/team`                   | Team goals: proposals, behind, due, achieved                              | AthleteGoals, GoalOptions, MyTeams, TeamGoals                                             | goals            | CreateGoal              | L/Err/404 Empty PTR        | `academorix://goals/team`           |
| `/medical/team`                 | Team medical status words                                                 | MyTeams, TeamMedicalStatus                                                                | medical          | —                       | L/Err/404 Empty PTR        | `academorix://medical/team`         |
| `/studio/board/[id]`            | Tactics board viewer + light edit                                         | StudioBoard, StudioSquad                                                                  | studio **(off)** | SaveStudioBoard         | L/Err/404 Empty PTR        | `academorix://studio/board/[id]`    |
| `/studio/lineup/[id]`           | Match-day lineup                                                          | StudioLineup, StudioSquad                                                                 | studio **(off)** | —                       | L/Err/404 Empty PTR        | `academorix://studio/lineup/[id]`   |
| `/studio/plan/[id]`             | Session plan on the touchline                                             | StudioPlan                                                                                | studio **(off)** | —                       | L/Err/404 Empty PTR        | `academorix://studio/plan/[id]`     |
| `/teams/[id]`                   | Team page: roster, load, goals, sessions                                  | Team, TeamGoals, TeamLoad                                                                 | teams            | —                       | L/Err/404 Empty PTR        | `academorix://teams/[id]`           |

#### Coach & staff (session safety, front desk) (5)

| Route                              | Purpose                                                         | Data (read hooks)      | Module flag         | Writes (mutation hooks) | States handled in code     | Deep link                               |
| ---------------------------------- | --------------------------------------------------------------- | ---------------------- | ------------------- | ----------------------- | -------------------------- | --------------------------------------- |
| `/front-desk`                      | Quick check-in at the gate (reception.checkin)                  | ReceptionBoard         | frontDesk **(off)** | DeskCheckIn             | L/Err/404 Empty PTR useCan | `academorix://front-desk`               |
| `/safety/report-incident` (sheet)  | Report an incident from a session                               | Athlete, SessionSafety | incidents           | ReportIncident          | L?                         | `academorix://safety/report-incident`   |
| `/safety/roll-call/[id]`           | Emergency roll-call (polls 5 s)                                 | EmergencyBroadcast     | emergency           | —                       | L/Err/404 Empty PTR        | `academorix://safety/roll-call/[id]`    |
| `/safety/session/[eventId]`        | Session safety: ratio, staff, tracker stages, pickup, incidents | SessionSafety          | pickup              | AdvanceSession          | L/Err/404 Empty PTR        | `academorix://safety/session/[eventId]` |
| `/safety/verify/[eventId]` (sheet) | Pickup verification: code, authorised person, unknown person    | SessionSafety          | pickup              | VerifyPickup            | L/Err/404 Empty PTR        | `academorix://safety/verify/[eventId]`  |

#### Family / guardian (40)

| Route                                      | Purpose                                                                         | Data (read hooks)                                                                                         | Module flag              | Writes (mutation hooks)                                                       | States handled in code | Deep link                                      |
| ------------------------------------------ | ------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- | ------------------------ | ----------------------------------------------------------------------------- | ---------------------- | ---------------------------------------------- |
| `/academorix-id/[linkId]` (sheet)          | Approve / decline / revoke a link                                               | MyAcademorixIds                                                                                           | globalIds **(off)**      | DecidePersonLink, RevokePersonLink                                            | L/Err/404 Empty PTR    | `academorix://academorix-id/[linkId]`          |
| `/academorix-id`                           | Academorix ID & link requests                                                   | MyAcademorixIds                                                                                           | globalIds **(off)**      | —                                                                             | L/Err/404 Empty PTR    | `academorix://academorix-id`                   |
| `/cases/[id]`                              | Case thread and outcome                                                         | ResolutionCase                                                                                            | financeOps **(off)**     | ReplyToCase                                                                   | L/Err/404 Empty PTR    | `academorix://cases/[id]`                      |
| `/cases`                                   | Help requests (cases)                                                           | MyCases                                                                                                   | financeOps **(off)**     | —                                                                             | L/Err/404 Empty PTR    | `academorix://cases`                           |
| `/cases/new` (sheet)                       | Open a case                                                                     | Family, MyOrders                                                                                          | financeOps **(off)**     | OpenCase                                                                      | L?                     | `academorix://cases/new`                       |
| `/contact-preferences/[athleteId]` (sheet) | Guardian channels + language per child                                          | Athlete                                                                                                   | —                        | SetGuardianPreferences                                                        | L/Err/404 Empty PTR    | `academorix://contact-preferences/[athleteId]` |
| `/documents`                               | Forms to sign + document records                                                | MyDocuments                                                                                               | documents                | AttachDocumentFile                                                            | L/Err/404 Empty PTR    | `academorix://documents`                       |
| `/documents/new` (sheet)                   | Add a document record                                                           | Athlete                                                                                                   | documents                | AddDocument                                                                   | L?                     | `academorix://documents/new`                   |
| `/documents/sign/[id]`                     | E-sign a waiver / consent                                                       | —                                                                                                         | documents                | DeclineSignature, SignDocument, SignatureRequest                              | L/Err/404 Empty PTR    | `academorix://documents/sign/[id]`             |
| `/enrollment`                              | Offers, waitlists, requests                                                     | FamilyEnrollment                                                                                          | enrollment               | —                                                                             | L/Err/404 Empty PTR    | `academorix://enrollment`                      |
| `/enrollment/offer/[id]` (sheet)           | Accept / decline a place offer (→ pay)                                          | FamilyEnrollment                                                                                          | enrollment               | RespondOffer                                                                  | L/Err/404 Empty PTR    | `academorix://enrollment/offer/[id]`           |
| `/enrollment/register` (sheet)             | Request a place (registration form)                                             | Family, RegistrationOptions                                                                               | enrollment               | SubmitRegistration                                                            | L/Err/404 Empty PTR    | `academorix://enrollment/register`             |
| `/facilities`                              | Book a court / lane; my bookings                                                | FacilityAvailability, MyFacilityBookings                                                                  | facilities               | BookFacility, BookableFacilities, CancelMyFacilityBooking                     | L/Err/404 Empty PTR    | `academorix://facilities`                      |
| `/family/family`                           | Household (children, guardians) + Me screen + sign out                          | Family, MessageInbox, MyAcademorixIds, MyDocuments, MyTeams, OnboardingSummary, SampleData, TenantContext | —                        | BookableFacilities, MarketingOverview                                         | L/Err/404 Empty PTR    | `academorix://family/family` (tab)             |
| `/family`                                  | Home: children, next up + RSVP, due, offers, alerts, news                       | Announcements, Family, FamilyEnrollment, FamilySafety, NotificationCounts                                 | —                        | RespondRsvp                                                                   | L/Err/404 Empty PTR    | `academorix://family` (tab)                    |
| `/family/payments`                         | Memberships, open invoices by child, history, wallet/orders/cases shortcuts     | Athlete, Family, Invoices, MyCases, MyOrders, Wallet                                                      | —                        | UpdateMembership                                                              | L/Err/404 Empty PTR    | `academorix://family/payments` (tab)           |
| `/family/progress`                         | Each child's cards, attendance, record                                          | Athlete, AthleteGoals, AthletePerformance, Family, Fixtures, FootbarStatus, PlayerCardExtras              | —                        | AwardSpecialCard, Awards, DisconnectFootbar, SetCardPhoto                     | L/Err/404 Empty PTR    | `academorix://family/progress` (tab)           |
| `/family/schedule`                         | Family agenda 21 days, per-child filter                                         | Events, Family                                                                                            | —                        | —                                                                             | L/Err/404 Empty PTR    | `academorix://family/schedule` (tab)           |
| `/footbar/connect/[athleteId]` (sheet)     | Connect Footbar (consent + OAuth return)                                        | FootbarStatus                                                                                             | wearables **(off)**      | ConfirmFootbarConnect, ConnectFootbar                                         | L/Err/404 Empty PTR    | `academorix://footbar/connect/[athleteId]`     |
| `/invoices/[id]`                           | Invoice lines and totals; Pay (payer only)                                      | Athlete, Family, Invoice, Wallet                                                                          | invoices                 | —                                                                             | L/Err/404 Empty PTR    | `academorix://invoices/[id]`                   |
| `/orders/[id]`                             | Order tracker, lines, tax invoice, refunds/returns/cases                        | Order                                                                                                     | payments                 | —                                                                             | L/Err/404 Empty PTR    | `academorix://orders/[id]`                     |
| `/orders`                                  | Household orders                                                                | MyOrders                                                                                                  | payments                 | —                                                                             | L/Err/404 Empty PTR    | `academorix://orders`                          |
| `/pay-split` (sheet)                       | Wallet credit + saved card / PaymentSheet                                       | —                                                                                                         | —                        | PayWithSplit, PaymentQuote                                                    | L/Err/404 Empty PTR    | `academorix://pay-split`                       |
| `/pay/[invoiceId]` (sheet)                 | Pay invoice = pay-split sheet                                                   | —                                                                                                         | invoices                 | PayWithSplit, PaymentQuote                                                    | L/Err/404 Empty PTR    | `academorix://pay/[invoiceId]`                 |
| `/payment-methods`                         | Saved cards: default, autopay, remove                                           | —                                                                                                         | invoices                 | RemovePaymentMethod, SavedPaymentMethods, SetAutopay, SetDefaultPaymentMethod | L/Err/404 Empty PTR    | `academorix://payment-methods`                 |
| `/payment-methods/new` (sheet)             | Add a card (SetupIntent PaymentSheet)                                           | —                                                                                                         | invoices                 | CreateCardSetup                                                               | —                      | `academorix://payment-methods/new`             |
| `/refund/[orderId]` (sheet)                | Request a refund                                                                | Order                                                                                                     | payments                 | RequestRefund                                                                 | L/Err/404 Empty PTR    | `academorix://refund/[orderId]`                |
| `/return/[orderId]` (sheet)                | Return / exchange kit                                                           | Order                                                                                                     | financeOps **(off)**     | RequestReturn                                                                 | L/Err/404 Empty PTR    | `academorix://return/[orderId]`                |
| `/safety/access/[athleteId]`               | Who viewed my child's data (access log)                                         | AccessLog                                                                                                 | pickup                   | —                                                                             | L/Err/404 Empty PTR    | `academorix://safety/access/[athleteId]`       |
| `/safety/alerts`                           | Emergency alerts: I'm safe / need help                                          | MyEmergencyAlerts                                                                                         | emergency                | AcknowledgeEmergency                                                          | L/Err/404 Empty PTR    | `academorix://safety/alerts`                   |
| `/safety/code` (sheet)                     | One pickup code: QR, countdown, share, cancel                                   | PickupOverview                                                                                            | pickup                   | CancelPickupCode                                                              | L/Err/404 Empty PTR    | `academorix://safety/code`                     |
| `/safety/consents/[athleteId]`             | Consent toggles + history                                                       | ConsentCenter                                                                                             | pickup                   | SetConsent                                                                    | L/Err/404 Empty PTR    | `academorix://safety/consents/[athleteId]`     |
| `/safety/incidents`                        | Incident reports awaiting sign-off                                              | Incidents                                                                                                 | incidents                | —                                                                             | L/Err/404 Empty PTR    | `academorix://safety/incidents`                |
| `/safety`                                  | Safety hub per child: tracker, pickup, incidents, consents, medical, access log | FamilySafety                                                                                              | pickup                   | —                                                                             | L/Err/404 Empty PTR    | `academorix://safety`                          |
| `/safety/medical-edit` (sheet)             | Edit medical card                                                               | MedicalCard                                                                                               | medicalRecords **(off)** | UpdateMedicalCard                                                             | L/Err/404 Empty PTR    | `academorix://safety/medical-edit`             |
| `/safety/medical/[athleteId]`              | Medical card (coach view inside session window)                                 | MedicalCard                                                                                               | medicalRecords **(off)** | —                                                                             | L/Err/404 Empty PTR    | `academorix://safety/medical/[athleteId]`      |
| `/safety/pickup-person` (sheet)            | Add / edit pickup person (photo)                                                | PickupOverview                                                                                            | pickup                   | SavePickupPerson                                                              | L/Err/404 Empty PTR    | `academorix://safety/pickup-person`            |
| `/safety/pickup/[athleteId]`               | Pickup people, one-time codes, history                                          | PickupOverview                                                                                            | pickup                   | CancelPickupCode, IssuePickupCode, RevokePickupPerson                         | L/Err/404 Empty PTR    | `academorix://safety/pickup/[athleteId]`       |
| `/safety/tracker/[athleteId]`              | Live session tracker (polls 20 s)                                               | SessionTracker                                                                                            | pickup                   | —                                                                             | L/Err/404 Empty PTR    | `academorix://safety/tracker/[athleteId]`      |
| `/wallet`                                  | Wallet credit lots, expiry, history                                             | Wallet                                                                                                    | financeOps **(off)**     | —                                                                             | L/Err/404 Empty PTR    | `academorix://wallet`                          |

#### Athlete (8)

| Route                | Purpose                                                | Data (read hooks)                                                                        | Module flag      | Writes (mutation hooks)                                                                     | States handled in code | Deep link                             |
| -------------------- | ------------------------------------------------------ | ---------------------------------------------------------------------------------------- | ---------------- | ------------------------------------------------------------------------------------------- | ---------------------- | ------------------------------------- |
| `/athlete/goal/[id]` | Goal detail in tab stack: check-in, share              | Athlete, Goal                                                                            | —                | CheckInGoal, CheerGoal, ConfirmMilestone, CreateShareLink, DecideGoal, DropGoal, ExtendGoal | L/Err/404 Empty PTR    | `academorix://athlete/goal/[id]`      |
| `/athlete/goals`     | Goals: current, past, propose                          | AthleteGoals, GoalOptions                                                                | goals            | CreateGoal                                                                                  | L/Err/404 Empty PTR    | `academorix://athlete/goals` (tab)    |
| `/athlete`           | Home: next session + self-RSVP, team, attendance, news | Announcements, Athlete, Events, MyRoles, NotificationCounts                              | —                | RespondRsvp                                                                                 | L/Err/404 Empty PTR    | `academorix://athlete` (tab)          |
| `/athlete/me`        | Me: profile, inbox, documents, settings, sign out      | Family, MessageInbox, MyDocuments, MyTeams, OnboardingSummary, SampleData, TenantContext | —                | MarketingOverview                                                                           | L/Err/404 Empty PTR    | `academorix://athlete/me` (tab)       |
| `/athlete/progress`  | Player card per enrollment, attendance, record         | Athlete, AthleteGoals, AthletePerformance, Fixtures, FootbarStatus, PlayerCardExtras     | —                | AwardSpecialCard, Awards, DisconnectFootbar, SetCardPhoto                                   | L/Err/404 Empty PTR    | `academorix://athlete/progress` (tab) |
| `/athlete/schedule`  | Own agenda with self-RSVP                              | Events                                                                                   | —                | —                                                                                           | L/Err/404 Empty PTR    | `academorix://athlete/schedule` (tab) |
| `/my-role/[id]`      | My role on a board (read-only)                         | MyRole                                                                                   | studio **(off)** | —                                                                                           | L/Err/404 Empty PTR    | `academorix://my-role/[id]`           |
| `/my-role`           | Boards and lineups shared by the coach                 | MyRoles                                                                                  | studio **(off)** | —                                                                                           | L/Err/404 Empty PTR    | `academorix://my-role`                |

#### Shared (every signed-in persona) (30)

| Route                                | Purpose                                                                         | Data (read hooks)                                                                    | Module flag              | Writes (mutation hooks)                                                                                       | States handled in code | Deep link                                        |
| ------------------------------------ | ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ | ------------------------ | ------------------------------------------------------------------------------------------------------------- | ---------------------- | ------------------------------------------------ |
| `/announcements`                     | Academy announcements, pinned first                                             | Announcements                                                                        | announcements            | —                                                                                                             | L/Err/404 Empty PTR    | `academorix://announcements`                     |
| `/calendar-subscribe` (sheet)        | One-way ICS feed: create, share, revoke                                         | CalendarFeeds                                                                        | schedule                 | CreateCalendarFeed, RevokeCalendarFeed                                                                        | L/Err/404 Empty PTR    | `academorix://calendar-subscribe`                |
| `/competition/[fixtureId]`           | Fixture; coach enters result                                                    | Athlete, Fixture                                                                     | competition **(off)**    | CreateShareLink, EnterFixtureResult                                                                           | L/Err/404 Empty PTR    | `academorix://competition/[fixtureId]`           |
| `/competition`                       | Fixtures & results for followed teams                                           | Competitions, Fixtures                                                               | competition **(off)**    | —                                                                                                             | L/Err/404 Empty PTR    | `academorix://competition`                       |
| `/competition/table/[competitionId]` | League / gala table or cup rounds                                               | Competition                                                                          | competition **(off)**    | —                                                                                                             | L/Err/404 Empty PTR    | `academorix://competition/table/[competitionId]` |
| `/consent` (sheet)                   | Analytics consent sheet (PostHog)                                               | —                                                                                    | —                        | —                                                                                                             | —                      | `academorix://consent`                           |
| `/development/[athleteId]`           | Performance tests, PBs, awards certificate                                      | Athlete, AthletePerformance                                                          | performance **(off)**    | Awards, CreateShareLink                                                                                       | L/Err/404 Empty PTR    | `academorix://development/[athleteId]`           |
| `/events/[id]`                       | Event detail (RSVP for family/athlete, cancel/chase for coach)                  | Event, EventLoad                                                                     | schedule                 | CancelEvent, ChaseRsvps                                                                                       | L/Err/404 Empty PTR    | `academorix://events/[id]`                       |
| `/footbar/session/[id]`              | One Footbar session: stats, splits, timeline                                    | WearableSession                                                                      | wearables **(off)**      | —                                                                                                             | L/Err/404 Empty PTR    | `academorix://footbar/session/[id]`              |
| `/footbar/sessions/[athleteId]`      | Footbar sessions by week                                                        | WearableSessions                                                                     | wearables **(off)**      | —                                                                                                             | L/Err/404 Empty PTR    | `academorix://footbar/sessions/[athleteId]`      |
| `/goals/[id]`                        | Goal detail: cheer (family), decide/confirm/extend/drop (coach)                 | Athlete, Goal                                                                        | goals                    | CheckInGoal, CheerGoal, ConfirmMilestone, CreateShareLink, DecideGoal, DropGoal, ExtendGoal                   | L/Err/404 Empty PTR    | `academorix://goals/[id]`                        |
| `/help/access`                       | Support grants given; revoke                                                    | SupportGrants                                                                        | —                        | RevokeSupportGrant                                                                                            | L/Err/404 Empty PTR    | `academorix://help/access`                       |
| `/help/contact` (sheet)              | Contact support (ticket) with build version                                     | —                                                                                    | —                        | CreateSupportTicket                                                                                           | —                      | `academorix://help/contact`                      |
| `/help/grant` (sheet)                | Grant support access (scope, hours, reason)                                     | —                                                                                    | —                        | CreateSupportGrant, RevokeSupportGrant                                                                        | —                      | `academorix://help/grant`                        |
| `/help`                              | Help articles for the screen, contact, grant support access                     | HelpForRoute, SupportGrants                                                          | —                        | —                                                                                                             | L/Err/404 Empty PTR    | `academorix://help`                              |
| `/medical/[athleteId]`               | Medical profile (guardian full; on-duty coach emergency subset)                 | MedicalProfile                                                                       | medicalRecords **(off)** | —                                                                                                             | L/Err/404 Empty PTR    | `academorix://medical/[athleteId]`               |
| `/messages/[id]`                     | Thread: send, hide for me, report to DSL, reply privately                       | MessageThread                                                                        | messages **(off)**       | HideMessage, ReplyPrivately, ReportMessage, SendMessage                                                       | L/Err/404 Empty PTR    | `academorix://messages/[id]`                     |
| `/messages`                          | Message inbox                                                                   | MessageInbox                                                                         | messages **(off)**       | —                                                                                                             | L/Err/404 Empty PTR    | `academorix://messages`                          |
| `/messages/new` (sheet)              | New thread / team broadcast (guardian auto-copied on under-18)                  | MessageContacts, MessageInbox, ThreadPreview                                         | messages **(off)**       | SendBroadcast, StartThread                                                                                    | L?                     | `academorix://messages/new`                      |
| `/notifications`                     | Notification inbox: folders, filters, inline actions, deep links                | NotificationPreferences, Notifications                                               | announcements            | ActOnNotification, MarkNotifications                                                                          | L/Err/404 Empty PTR    | `academorix://notifications`                     |
| `/notifications/preferences`         | Category × channel matrix, digest, quiet hours, marketing consent               | MyMarketingConsent, NotificationPreferences                                          | announcements            | SetMyMarketingConsent, UpdateNotificationPreferences                                                          | L/Err/404 Empty PTR    | `academorix://notifications/preferences`         |
| `/notifications/push` (sheet)        | Push primer, then OS prompt, then device registration                           | —                                                                                    | announcements            | RegisterPushDevice                                                                                            | —                      | `academorix://notifications/push`                |
| `/onboarding`                        | Personal journey: language, appearance, notifications, security, role steps     | Journey                                                                              | —                        | RegisterPushDevice, UpdateNotificationPreferences                                                             | L?                     | `academorix://onboarding`                        |
| `/players/[id]`                      | Athlete profile: card, goals, timeline, consents, documents (coach + family)    | Athlete, AthleteGoals, AthleteTimeline, FootbarStatus, GoalOptions, PlayerCardExtras | athletes                 | AwardSpecialCard, CreateGoal, CreateShareLink, DisconnectFootbar, SetCardPhoto, SetConsents, UpdateAttributes | L/Err/404 Empty PTR    | `academorix://players/[id]`                      |
| `/safety/concern` (sheet)            | Raise a safeguarding concern (receipt only)                                     | Athlete, SessionSafety                                                               | raiseConcern **(off)**   | RaiseConcern                                                                                                  | L?                     | `academorix://safety/concern`                    |
| `/safety/incident/[id]`              | Incident: guardian sign-off, coach RTP advance                                  | Incident                                                                             | incidents                | AdvanceRtp, SignOffIncident                                                                                   | L/Err/404 Empty PTR    | `academorix://safety/incident/[id]`              |
| `/settings`                          | Appearance, language, digits, biometrics, notifications, privacy, help, version | EffectiveSettings, OnboardingSummary, SampleData                                     | —                        | SaveSetting                                                                                                   | L/Err/404 Empty PTR    | `academorix://settings`                          |
| `/switch-academy` (sheet)            | Academy switcher (server checks membership)                                     | —                                                                                    | —                        | —                                                                                                             | —                      | `academorix://switch-academy`                    |
| `/switch-profile` (sheet)            | Persona switcher, academy list, sign out                                        | —                                                                                    | —                        | —                                                                                                             | —                      | `academorix://switch-profile`                    |
| `/switch-scope` (sheet)              | Scope chip sheet (teams / branches in grants)                                   | —                                                                                    | —                        | —                                                                                                             | —                      | `academorix://switch-scope`                      |

### Test matrix

Device classes and the simulators that stand for them (CI uses the newest runtime the EAS image
ships; names below are Xcode 26 defaults):

| Class                     | Simulator             | Width class (portrait / landscape)                               | Notes                                       |
| ------------------------- | --------------------- | ---------------------------------------------------------------- | ------------------------------------------- |
| Phone S 6.1"              | iPhone 17             | compact / compact                                                | the reference phone for every automated run |
| Phone L 6.9"              | iPhone 17 Pro Max     | compact / medium (landscape is locked to portrait by `app.json`) | screenshots only                            |
| Tablet M 11"              | iPad Air 11-inch (M3) | medium / expanded                                                | portrait automated                          |
| Tablet L 13"              | iPad Pro 13-inch (M5) | medium / expanded                                                | portrait + landscape automated              |
| Split View ½              | 13" in Split View     | medium (½ landscape) / compact (⅓)                               | manual: Maestro cannot drive Split View     |
| Split View ⅓ / Slide Over | 13"                   | compact                                                          | manual                                      |

Other dimensions: locale `en` · `ar` (RTL) · `ru`; theme light · dark (`xcrun simctl ui <udid>
appearance dark`); text size default · XXL (`xcrun simctl ui <udid> content_size
accessibility-extra-extra-extra-large`); VoiceOver (manual; Accessibility Inspector audit is
semi-automated, task 9.4).

**How a row reads.** "Phone S/L", "Tablet …", "Split ⅓" are layout columns; "en / ar / ru" are
locale columns at Phone S + Tablet L; "dark", "XXL", "VoiceOver" are checked at Phone S in `en`.
A route marked `A` is driven by a journey (listed) and screenshotted per device × locale × theme;
`M` is on the Device Checklist; `A¹` is covered by the Coming-soon sweep (task 7.9) in a
staging-flag build, and manual in development where every module is on. `ru` stays `M` until the
`ru` catalogue lands (task 3.7), then becomes `A` for every `A` row.

Counts: 102 routes; 26 journey-driven pilot routes (`A`); 28 behind an off module (`A¹`; two of
them, `messages/new` and `messages/[id]`, are also driven by E2 in development); 48 manual-only
today. Task 7.10 (screenshot tour by deep link) and the per-persona flows in wave 3 move the 48 to `A`
for layout/locale/theme; VoiceOver and Split View remain manual by nature.

#### Entry & auth (signed out)

| Route              | Staging | Phone S/L | Tablet portrait | Tablet landscape | Split ⅓ | en  | ar (RTL) | ru  | dark | XXL | VoiceOver | Journeys                               |
| ------------------ | ------- | --------- | --------------- | ---------------- | ------- | --- | -------- | --- | ---- | --- | --------- | -------------------------------------- |
| `/coming-soon`     | pilot   | M         | M               | M                | M       | M   | M        | M   | M    | M   | M         | —                                      |
| `/forgot-password` | pilot   | M         | M               | M                | M       | M   | M        | M   | M    | M   | M         | —                                      |
| `/`                | pilot   | A         | A               | A                | M       | A   | A        | M   | A    | M   | M         | J1, J2, J3, J4, J5, J6, E1, E2, E3, E4 |
| `/s/[token]`       | pilot   | M         | M               | M                | M       | M   | M        | M   | M    | M   | M         | —                                      |
| `/sign-in`         | pilot   | A         | A               | A                | M       | A   | A        | M   | A    | M   | M         | J1, J2, J3, J4, J5, J6, E1, E2, E3, E4 |
| `/support/enter`   | pilot   | M         | M               | M                | M       | M   | M        | M   | M    | M   | M         | —                                      |

#### Coach

| Route                   | Staging      | Phone S/L | Tablet portrait | Tablet landscape | Split ⅓ | en  | ar (RTL) | ru  | dark | XXL | VoiceOver | Journeys |
| ----------------------- | ------------ | --------- | --------------- | ---------------- | ------- | --- | -------- | --- | ---- | --- | --------- | -------- |
| `/attendance/[eventId]` | pilot        | A         | A               | A                | M       | A   | A        | M   | A    | M   | M         | J3, E2   |
| `/coach/me`             | pilot        | A         | A               | A                | M       | A   | A        | M   | A    | M   | M         | J3, E2   |
| `/coach/notes`          | pilot        | M         | M               | M                | M       | M   | M        | M   | M    | M   | M         | —        |
| `/coach/plans`          | off (studio) | A¹        | M               | M                | –       | A¹  | A¹       | –   | –    | –   | –         | —        |
| `/coach/roster`         | pilot        | M         | M               | M                | M       | M   | M        | M   | M    | M   | M         | —        |
| `/coach`                | pilot        | A         | A               | A                | M       | A   | A        | M   | A    | M   | M         | J3, E2   |
| `/coach/schedule`       | pilot        | M         | M               | M                | M       | M   | M        | M   | M    | M   | M         | —        |
| `/goals/team`           | pilot        | M         | M               | M                | M       | M   | M        | M   | M    | M   | M         | —        |
| `/medical/team`         | pilot        | M         | M               | M                | M       | M   | M        | M   | M    | M   | M         | —        |
| `/studio/board/[id]`    | off (studio) | A¹        | M               | M                | –       | A¹  | A¹       | –   | –    | –   | –         | —        |
| `/studio/lineup/[id]`   | off (studio) | A¹        | M               | M                | –       | A¹  | A¹       | –   | –    | –   | –         | —        |
| `/studio/plan/[id]`     | off (studio) | A¹        | M               | M                | –       | A¹  | A¹       | –   | –    | –   | –         | —        |
| `/teams/[id]`           | pilot        | M         | M               | M                | M       | M   | M        | M   | M    | M   | M         | —        |

#### Coach & staff (session safety, front desk)

| Route                       | Staging         | Phone S/L | Tablet portrait | Tablet landscape | Split ⅓ | en  | ar (RTL) | ru  | dark | XXL | VoiceOver | Journeys |
| --------------------------- | --------------- | --------- | --------------- | ---------------- | ------- | --- | -------- | --- | ---- | --- | --------- | -------- |
| `/front-desk`               | off (frontDesk) | A¹        | M               | M                | –       | A¹  | A¹       | –   | –    | –   | –         | —        |
| `/safety/report-incident`   | pilot           | M         | M               | M                | M       | M   | M        | M   | M    | M   | M         | —        |
| `/safety/roll-call/[id]`    | pilot           | M         | M               | M                | M       | M   | M        | M   | M    | M   | M         | —        |
| `/safety/session/[eventId]` | pilot           | A         | A               | A                | M       | A   | A        | M   | A    | M   | M         | J3       |
| `/safety/verify/[eventId]`  | pilot           | A         | A               | A                | M       | A   | A        | M   | A    | M   | M         | J3       |

#### Family / guardian

| Route                              | Staging              | Phone S/L | Tablet portrait | Tablet landscape | Split ⅓ | en  | ar (RTL) | ru  | dark | XXL | VoiceOver | Journeys           |
| ---------------------------------- | -------------------- | --------- | --------------- | ---------------- | ------- | --- | -------- | --- | ---- | --- | --------- | ------------------ |
| `/academorix-id/[linkId]`          | off (globalIds)      | A¹        | M               | M                | –       | A¹  | A¹       | –   | –    | –   | –         | —                  |
| `/academorix-id`                   | off (globalIds)      | A¹        | M               | M                | –       | A¹  | A¹       | –   | –    | –   | –         | —                  |
| `/cases/[id]`                      | off (financeOps)     | A¹        | M               | M                | –       | A¹  | A¹       | –   | –    | –   | –         | —                  |
| `/cases`                           | off (financeOps)     | A¹        | M               | M                | –       | A¹  | A¹       | –   | –    | –   | –         | —                  |
| `/cases/new`                       | off (financeOps)     | A¹        | M               | M                | –       | A¹  | A¹       | –   | –    | –   | –         | —                  |
| `/contact-preferences/[athleteId]` | pilot                | M         | M               | M                | M       | M   | M        | M   | M    | M   | M         | —                  |
| `/documents`                       | pilot                | M         | M               | M                | M       | M   | M        | M   | M    | M   | M         | —                  |
| `/documents/new`                   | pilot                | M         | M               | M                | M       | M   | M        | M   | M    | M   | M         | —                  |
| `/documents/sign/[id]`             | pilot                | M         | M               | M                | M       | M   | M        | M   | M    | M   | M         | —                  |
| `/enrollment`                      | pilot                | M         | M               | M                | M       | M   | M        | M   | M    | M   | M         | —                  |
| `/enrollment/offer/[id]`           | pilot                | M         | M               | M                | M       | M   | M        | M   | M    | M   | M         | —                  |
| `/enrollment/register`             | pilot                | M         | M               | M                | M       | M   | M        | M   | M    | M   | M         | —                  |
| `/facilities`                      | pilot                | M         | M               | M                | M       | M   | M        | M   | M    | M   | M         | —                  |
| `/family/family`                   | pilot                | A         | A               | A                | M       | A   | A        | M   | A    | M   | M         | J1, J2, J5, E1, E4 |
| `/family`                          | pilot                | A         | A               | A                | M       | A   | A        | M   | A    | M   | M         | J1, J2, J5, E1, E4 |
| `/family/payments`                 | pilot                | A         | A               | A                | M       | A   | A        | M   | A    | M   | M         | J1, E1             |
| `/family/progress`                 | pilot                | A         | A               | A                | M       | A   | A        | M   | A    | M   | M         | J1                 |
| `/family/schedule`                 | pilot                | A         | A               | A                | M       | A   | A        | M   | A    | M   | M         | J1                 |
| `/footbar/connect/[athleteId]`     | off (wearables)      | A¹        | M               | M                | –       | A¹  | A¹       | –   | –    | –   | –         | —                  |
| `/invoices/[id]`                   | pilot                | A         | A               | A                | M       | A   | A        | M   | A    | M   | M         | J1, E1             |
| `/orders/[id]`                     | pilot                | M         | M               | M                | M       | M   | M        | M   | M    | M   | M         | —                  |
| `/orders`                          | pilot                | M         | M               | M                | M       | M   | M        | M   | M    | M   | M         | —                  |
| `/pay-split`                       | pilot                | A         | A               | A                | M       | A   | A        | M   | A    | M   | M         | E1                 |
| `/pay/[invoiceId]`                 | pilot                | A         | A               | A                | M       | A   | A        | M   | A    | M   | M         | E1                 |
| `/payment-methods`                 | pilot                | M         | M               | M                | M       | M   | M        | M   | M    | M   | M         | —                  |
| `/payment-methods/new`             | pilot                | M         | M               | M                | M       | M   | M        | M   | M    | M   | M         | —                  |
| `/refund/[orderId]`                | pilot                | M         | M               | M                | M       | M   | M        | M   | M    | M   | M         | —                  |
| `/return/[orderId]`                | off (financeOps)     | A¹        | M               | M                | –       | A¹  | A¹       | –   | –    | –   | –         | —                  |
| `/safety/access/[athleteId]`       | pilot                | M         | M               | M                | M       | M   | M        | M   | M    | M   | M         | —                  |
| `/safety/alerts`                   | pilot                | M         | M               | M                | M       | M   | M        | M   | M    | M   | M         | —                  |
| `/safety/code`                     | pilot                | A         | A               | A                | M       | A   | A        | M   | A    | M   | M         | J2                 |
| `/safety/consents/[athleteId]`     | pilot                | M         | M               | M                | M       | M   | M        | M   | M    | M   | M         | —                  |
| `/safety/incidents`                | pilot                | M         | M               | M                | M       | M   | M        | M   | M    | M   | M         | —                  |
| `/safety`                          | pilot                | A         | A               | A                | M       | A   | A        | M   | A    | M   | M         | J2                 |
| `/safety/medical-edit`             | off (medicalRecords) | A¹        | M               | M                | –       | A¹  | A¹       | –   | –    | –   | –         | —                  |
| `/safety/medical/[athleteId]`      | off (medicalRecords) | A¹        | M               | M                | –       | A¹  | A¹       | –   | –    | –   | –         | —                  |
| `/safety/pickup-person`            | pilot                | M         | M               | M                | M       | M   | M        | M   | M    | M   | M         | —                  |
| `/safety/pickup/[athleteId]`       | pilot                | A         | A               | A                | M       | A   | A        | M   | A    | M   | M         | J2                 |
| `/safety/tracker/[athleteId]`      | pilot                | M         | M               | M                | M       | M   | M        | M   | M    | M   | M         | —                  |
| `/wallet`                          | off (financeOps)     | A¹        | M               | M                | –       | A¹  | A¹       | –   | –    | –   | –         | —                  |

#### Athlete

| Route                | Staging      | Phone S/L | Tablet portrait | Tablet landscape | Split ⅓ | en  | ar (RTL) | ru  | dark | XXL | VoiceOver | Journeys       |
| -------------------- | ------------ | --------- | --------------- | ---------------- | ------- | --- | -------- | --- | ---- | --- | --------- | -------------- |
| `/athlete/goal/[id]` | pilot        | M         | M               | M                | M       | M   | M        | M   | M    | M   | M         | —              |
| `/athlete/goals`     | pilot        | A         | A               | A                | M       | A   | A        | M   | A    | M   | M         | J4             |
| `/athlete`           | pilot        | A         | A               | A                | M       | A   | A        | M   | A    | M   | M         | J4, J5, J6, E3 |
| `/athlete/me`        | pilot        | A         | A               | A                | M       | A   | A        | M   | A    | M   | M         | J4, J5, J6, E3 |
| `/athlete/progress`  | pilot        | A         | A               | A                | M       | A   | A        | M   | A    | M   | M         | J4, E3         |
| `/athlete/schedule`  | pilot        | M         | M               | M                | M       | M   | M        | M   | M    | M   | M         | —              |
| `/my-role/[id]`      | off (studio) | A¹        | M               | M                | –       | A¹  | A¹       | –   | –    | –   | –         | —              |
| `/my-role`           | off (studio) | A¹        | M               | M                | –       | A¹  | A¹       | –   | –    | –   | –         | —              |

#### Shared (every signed-in persona)

| Route                                | Staging              | Phone S/L | Tablet portrait | Tablet landscape | Split ⅓ | en  | ar (RTL) | ru  | dark | XXL | VoiceOver | Journeys |
| ------------------------------------ | -------------------- | --------- | --------------- | ---------------- | ------- | --- | -------- | --- | ---- | --- | --------- | -------- |
| `/announcements`                     | pilot                | M         | M               | M                | M       | M   | M        | M   | M    | M   | M         | —        |
| `/calendar-subscribe`                | pilot                | M         | M               | M                | M       | M   | M        | M   | M    | M   | M         | —        |
| `/competition/[fixtureId]`           | off (competition)    | A¹        | M               | M                | –       | A¹  | A¹       | –   | –    | –   | –         | —        |
| `/competition`                       | off (competition)    | A¹        | M               | M                | –       | A¹  | A¹       | –   | –    | –   | –         | —        |
| `/competition/table/[competitionId]` | off (competition)    | A¹        | M               | M                | –       | A¹  | A¹       | –   | –    | –   | –         | —        |
| `/consent`                           | pilot                | M         | M               | M                | M       | M   | M        | M   | M    | M   | M         | —        |
| `/development/[athleteId]`           | off (performance)    | A¹        | M               | M                | –       | A¹  | A¹       | –   | –    | –   | –         | —        |
| `/events/[id]`                       | pilot                | A         | A               | A                | M       | A   | A        | M   | A    | M   | M         | J3       |
| `/footbar/session/[id]`              | off (wearables)      | A¹        | M               | M                | –       | A¹  | A¹       | –   | –    | –   | –         | —        |
| `/footbar/sessions/[athleteId]`      | off (wearables)      | A¹        | M               | M                | –       | A¹  | A¹       | –   | –    | –   | –         | —        |
| `/goals/[id]`                        | pilot                | M         | M               | M                | M       | M   | M        | M   | M    | M   | M         | —        |
| `/help/access`                       | pilot                | M         | M               | M                | M       | M   | M        | M   | M    | M   | M         | —        |
| `/help/contact`                      | pilot                | M         | M               | M                | M       | M   | M        | M   | M    | M   | M         | —        |
| `/help/grant`                        | pilot                | M         | M               | M                | M       | M   | M        | M   | M    | M   | M         | —        |
| `/help`                              | pilot                | M         | M               | M                | M       | M   | M        | M   | M    | M   | M         | —        |
| `/medical/[athleteId]`               | off (medicalRecords) | A¹        | M               | M                | –       | A¹  | A¹       | –   | –    | –   | –         | —        |
| `/messages/[id]`                     | off (messages)       | A¹        | M               | M                | –       | A¹  | A¹       | –   | –    | –   | –         | E2       |
| `/messages`                          | off (messages)       | A¹        | M               | M                | –       | A¹  | A¹       | –   | –    | –   | –         | —        |
| `/messages/new`                      | off (messages)       | A¹        | M               | M                | –       | A¹  | A¹       | –   | –    | –   | –         | E2       |
| `/notifications`                     | pilot                | M         | M               | M                | M       | M   | M        | M   | M    | M   | M         | —        |
| `/notifications/preferences`         | pilot                | M         | M               | M                | M       | M   | M        | M   | M    | M   | M         | —        |
| `/notifications/push`                | pilot                | M         | M               | M                | M       | M   | M        | M   | M    | M   | M         | —        |
| `/onboarding`                        | pilot                | A         | A               | A                | M       | A   | A        | M   | A    | M   | M         | J1       |
| `/players/[id]`                      | pilot                | M         | M               | M                | M       | M   | M        | M   | M    | M   | M         | —        |
| `/safety/concern`                    | off (raiseConcern)   | A¹        | M               | M                | –       | A¹  | A¹       | –   | –    | –   | –         | —        |
| `/safety/incident/[id]`              | pilot                | M         | M               | M                | M       | M   | M        | M   | M    | M   | M         | —        |
| `/settings`                          | pilot                | A         | A               | A                | M       | A   | A        | M   | A    | M   | M         | J6       |
| `/switch-academy`                    | pilot                | M         | M               | M                | M       | M   | M        | M   | M    | M   | M         | —        |
| `/switch-profile`                    | pilot                | A         | A               | A                | M       | A   | A        | M   | A    | M   | M         | J5       |
| `/switch-scope`                      | pilot                | M         | M               | M                | M       | M   | M        | M   | M    | M   | M         | —        |

### Automation: Maestro

**Layout** (existing convention, extended):

```
apps/academorix/mobile/__tests__/maestro/
  config.yaml                      flows: journeys/*.yaml (fixture-era top-level flows removed, task 7.1)
  subflows/
    launch-live.yaml               clean launch, connect dev client to Metro (existing)
    sign-in-live.yaml              pick the seeded account from the dev list (existing, development only)
    sign-in-email.yaml             NEW — type EMAIL + DEMO_PASSWORD (staging, release builds)
    skip-onboarding.yaml           NEW — "Finish later" when the personal journey auto-opens
    sign-out-persona.yaml          NEW — Me (coach, athlete) or Family (family) → Sign out → confirm
    sign-out.yaml                  existing; taps "Me" only — replaced by sign-out-persona (task 7.2)
  journeys/
    parent-pay-invoice.yaml        E1 (existing, needs Stripe test keys; development only)
    coach-message-parent.yaml      E2 (attendance half moved to J3; `dev-only`: sends a real message)
    account-delete.yaml            task 15.4 (`dev-only`: deletes Rami Saab; re-seed after)
    athlete-profile.yaml           E3 (existing)
    sign-out.yaml                  E4 (existing; fails today — Sara's tab set has no "Me")
    family-home-payments.yaml      J1 NEW
    family-safety-pickup-code.yaml J2 NEW
    coach-session-safety.yaml      J3 NEW
    athlete-progress-goals.yaml    J4 NEW
    session-isolation.yaml         J5 NEW (the multi-user sign-out bug)
    locale-arabic-rtl.yaml         J6 NEW
  generated/                       `pnpm --filter @academorix/mobile maestro:tours` from the route inventory
    coming-soon-sweep.yaml         task 7.9 — production-off modules land on comingSoon.module.<key>
    tour-<persona>.yaml            task 7.10 — screenshot every parameterless route of the persona
  baselines/<device>/<locale>/<theme>/*.png   reviewed screenshots (task 9.2)
```

**Tags:** `journey` (all), `smoke` (J1, J3, J4 — PR runs), `rtl` (J6 and the `ar` re-runs),
`session` (J5, E4), `payments` (E1), `dev-only` (E2, account-delete — CI excludes it),
`sweep` / `production-flags` and `tour` (generated, run by hand). CI selects with
`--include-tags` / `--exclude-tags`.

**Environment per run** (never written in a file): `DEMO_PASSWORD`; on staging also `EMAIL_*`
per persona (`EMAIL_SARA`, `EMAIL_LINA`, `EMAIL_ZAIN`) read from Infisical `/ci` — e-mail
addresses are not secret but are kept out of flows so a seed change does not break them;
`LOCALE` (`en` | `ar`) for the screenshot suffix. The simulator's language is set before the run
(`xcrun simctl spawn <udid> defaults write -g AppleLanguages '("ar")'`) only for the device-locale
check; the app's own language is switched in-app by J6.

**Selectors.** The `testID`s below are in the app (row 4.28; two deviations: `pickup.code.*` / `pickup.cancel.*` end in the code value, since a pickup code has no id of its own, and `settings.deleteAccount` waits for the in-app delete screen). Flows scaffolded with this spec first used translated text and
accessibility labels that exist (grepped, listed under each flow's header). Tasks 5.1–5.6 (wave 1) add the
`testID`s below; flows then switch to `id:` selectors (task 7.11). Convention:
`<route-or-component>.<element>[.<entity-id>]`, camelCase segments.

### Missing testIDs (tasks 5.1–5.6)

| testID                                                                                                                                                                                          | Where                                                                                                     | Used by                        |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- | ------------------------------ |
| `signIn.email`, `signIn.password`, `signIn.submit`, `signIn.account.<userId>`                                                                                                                   | `app/sign-in.tsx`, `components/auth/password-field.tsx`                                                   | all                            |
| `onboarding.finishLater`, `onboarding.next`, `onboarding.language.<code>`                                                                                                                       | `app/onboarding.tsx`                                                                                      | skip-onboarding                |
| `me.settings`, `me.signOut`, `signOutConfirm` (alert → replace with sheet or keep text)                                                                                                         | `components/shared/me-screen.tsx`, `app/switch-profile.tsx`                                               | sign-out-persona               |
| `home.child.<athleteId>`, `home.rsvp.going.<eventId>`, `home.rsvp.notGoing.<eventId>`, `home.safety.open`                                                                                       | `components/family/*`, `components/schedule/rsvp-*`, `components/safety/family-safety-entry.tsx`          | J1, J2, J5                     |
| `payments.invoice.<invoiceId>`, `invoice.pay`, `invoice.payWithWallet`, `invoice.howToPay`                                                                                                      | `components/commerce/invoice-row.tsx`, `app/invoices/[id].tsx`                                            | J1, E1                         |
| `safety.child.<athleteId>.pickup`, `pickup.issueSelf`, `pickup.issue.<personId>`, `pickup.code.<codeId>`, `pickup.cancel.<codeId>`, `pickupCode.value`, `pickupCode.share`, `pickupCode.cancel` | `app/safety/index.tsx`, `app/safety/pickup/[athleteId].tsx`, `app/safety/code.tsx`                        | J2                             |
| `today.takeAttendance.<eventId>`, `today.sessionSafety.<eventId>`, `attendance.markAllPresent`, `attendance.row.<athleteId>`, `attendance.submit`, `attendance.submitted`                       | `components/coach/*`, `app/attendance/[eventId].tsx`                                                      | J3, E2                         |
| `event.sessionSafety`, `sessionSafety.staff`, `sessionSafety.roster`, `sessionSafety.verifyPickup`, `sessionSafety.reportIncident`, `verifyPickup.codeInput`                                    | `components/event/coach-panel.tsx`, `app/safety/session/[eventId].tsx`, `app/safety/verify/[eventId].tsx` | J3                             |
| `progress.card.<enrollmentId>`, `goals.propose`, `goalForm.close`, `goals.item.<goalId>`                                                                                                        | `components/player-card/*`, `app/athlete/(goals)/goals.tsx`, `components/goals/goal-form-sheet.tsx`       | J4, E3                         |
| `settings.language.<code>`, `settings.deleteAccount`, `settings.biometricUnlock`                                                                                                                | `app/settings.tsx`, `components/settings/*`                                                               | J6, task 15.3                  |
| `messagesNew.search`, `messagesNew.contact.<userId>`, `messagesNew.subject`, `messagesNew.body`, `messagesNew.send`; `accountDeletion.confirmInput`, `accountDeletion.confirm`, `accountDeletion.cancel` | `app/messages/new.tsx`, `app/account-deletion.tsx` | E2, account-delete |
| `state.loading`, `state.error`, `state.retry`, `state.empty`, `state.notFound`, `state.notAvailable`                                                                                            | `components/ui/screen.tsx`, `components/ui/empty.tsx`                                                     | every flow's failure diagnosis |
| `playerCard.award.<athleteId>`, `arrival.children.mine.<athleteId>`                                                                                                                              | `components/player-card/enrollment-card.tsx`, `components/onboarding/arrival-steps.tsx`                   | coach-award-special, first-run-family |
| `roster.team.<teamId>`, `team.roster.<athleteId>`, `signIn.password.toggle` (any `PasswordField` with a testID gets `<testID>.toggle`), `arrival.finishLater`, `privateSession.cancel`, `me.settings` | `components/coach/roster-team-row.tsx`, `components/coach/team-detail.tsx`, `components/ui/password-field.tsx`, `components/onboarding/journey-frame.tsx`, `app/private-sessions/[id].tsx`, `components/shared/me-screen.tsx` | coach / all |
| `comingSoon.root`, `comingSoon.module.<key>`                                                                                                                                                    | `app/coming-soon.tsx`                                                                                     | sweep (6.9)                    |
| `banner.offline`, `banner.unreachable`                                                                                                                                                          | `components/config-gate.tsx`                                                                              | task 16.1                      |

`NativeTabs.Trigger` exposes no `testID` prop in expo-router 57; tabs stay addressed by their
translated label (`mobile.tab.*`), which is why J6 asserts the Arabic tab labels.

### Screenshot assertions

Maestro `takeScreenshot` writes PNGs; `apps/academorix/mobile/scripts/compare-screenshots.mjs` (task 9.1)
compares each against `baselines/<device>/<locale>/<theme>/<name>.png` with `pixelmatch`
(threshold 0.1, fail above 1 % of unmasked pixels). Masks per screen (status bar, countdowns,
"in 12 min", avatars) live in `baselines/masks.json`. Baselines are created by a human-reviewed
run (`--update`), never by CI. The run uploads `screenshots/` and `diffs/` as artefacts.

### API contract specs

`apps/academorix/journeys/src/__tests__/mobile-contract/` (Playwright project `mobile-contract`, no browser): for each Persona
Account, sign in through `POST /dev/sign-in` (local) or password (staging), then call the
endpoint behind each pilot route's read hooks (map generated from the inventory + the
`packages/academorix/api` route table `packages/academorix/api/src/http/routes-*.ts`) and assert: status 200, the
`@academorix/api` type via its zod/fit check, and non-empty data where a journey needs it (the
"seed expectations" list in task 4.5). Negative cases (Requirement 8.2): Sara asks for Zain's
athlete, Khalid's other invoice ids from another family, a pickup overview of a non-child →
`not_found`. Runs with `pnpm --filter @academorix/journeys test:mobile-contract`.

### CI

**EAS (primary)** — `apps/academorix/mobile/.eas/workflows/e2e.yml`:

```yaml
name: Mobile e2e
on:
  pull_request: { branches: ["main"], paths: ["apps/academorix/mobile/**", "packages/**"] }
  push: { branches: ["main"], paths: ["apps/academorix/mobile/**", "packages/**"] }
  workflow_dispatch: {}
jobs:
  build_sim:
    type: build
    params: { platform: ios, profile: e2e }          # e2e profile: ios.simulator true, environment preview, APP_ENV=staging
  maestro_phone:
    needs: [build_sim]
    type: maestro
    params:
      build_id: ${{ needs.build_sim.outputs.build_id }}
      flow_path: [".maestro/journeys"]
      # device + tags + env per the EAS maestro job schema — validate with `eas workflow:validate`
  maestro_tablet:
    needs: [build_sim]
    type: maestro
    params: { build_id: ${{ needs.build_sim.outputs.build_id }}, flow_path: [".maestro/journeys"] }
```

The `e2e` build profile (task 11.1) is a **release** simulator build (no Metro, no dev launcher),
so flows use `sign-in-email.yaml`; it points at staging (seeded by `seed-env.sh staging`). PRs run
`smoke`; `main` and `workflow_dispatch` run everything in `en` then `ar`. `production.yml` gains a
first job that requires the latest `e2e` run for the commit to be green (task 11.4). The exact
`maestro` job parameters (device selection, tags, env) must be checked against the current EAS
schema (`npx -y eas-cli@latest workflow:validate`) when task 11.2 is done — this design does not
assume field names beyond `build_id` and `flow_path`.

**GitHub (fallback)** — `.github/workflows/mobile-e2e.yml` on `macos-15`: checkout, pnpm install
(with `HEROUI_AUTH_TOKEN` / `UNIWIND_AUTH_TOKEN` from Infisical OIDC), `npx expo prebuild -p ios`,
`xcodebuild -sdk iphonesimulator -configuration Release`, boot iPhone 17 + iPad Pro 13",
`maestro test`, compare screenshots, upload artefacts. Used when EAS concurrency or the
`maestro` job type is unavailable.

**Local** — unchanged from `apps/academorix/help/src/internal/runbooks/testing.md`: iPhone 17 Pro simulator, Metro `:8082`,
`sign-in-live.yaml`. The iPad run uses a second booted simulator that no other session uses.

### Known issues: root causes and fixes

| #   | Issue                                             | Evidence                                                                                                                                                                                                                                                                                                                                                                                              | Fix (task)                                  |
| --- | ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| K1  | **Sign-out leaks the previous user's data**       | `lib/session.tsx` `signOut`: `qc.clear()` runs while persona stacks are mounted (observers refetch), push device stays registered to the old user, per-academy scope keys (`lib/tenancy.tsx`), pending files (`lib/media.ts`), card tiers, assistant notice and analytics identity survive                                                                                                            | reproduce in J5 first (7.7), then 14.1–14.4 |
| K2  | **Account deletion missing** (App Store 5.1.1(v)) | `grep -ri "delete.*account" apps/academorix/mobile` → nothing                                                                                                                                                                                                                                                                                                                                                    | 15.1–15.4                                   |
| K3  | **Arabic RTL flip needs a manual restart**        | `lib/i18n.tsx` `reloadApp`: `Updates.reloadAsync()` is a no-op when expo-updates has no update URL (local Release builds, `e2e` profile), so the "Close and reopen" fallback shows                                                                                                                                                                                                                    | 3.1                                         |
| K4  | **Arabic glyphs break in large titles**           | `components/tab-stack.tsx` large title = `BarlowCondensed_800ExtraBold_Italic` (Latin only) + uppercase; `Eyebrow` `tracking-wider` splits joined letters                                                                                                                                                                                                                                             | 3.2                                         |
| K5  | **Untranslated strings**                          | 40 / 261 `.tsx` files call `t()`; literal English in `QueryState`, `commerce/shortcuts.tsx`, `front-desk-entry.tsx`, `safety/*`, `me-screen.tsx`, alerts                                                                                                                                                                                                                                              | 3.3–3.6                                     |
| K6  | **Russian locale missing**                        | `packages/figentra/i18n/src/core/definitions/index.ts` lists `en`, `ar`, pseudo only                                                                                                                                                                                                                                                                                                                                    | 3.7, 3.8                                    |
| K7  | **iPad sign-in stretched**                        | sign-in form spans the full width on `medium`/`expanded`; tablet Auth Frame PR in flight                                                                                                                                                                                                                                                                                                              | 2.1 (land + verify)                         |
| K8  | **iPad tab bar centred across Split View**        | NativeTabs already pass `sidebarAdaptable`; the floating bar centres on the screen, not the window, in Split View; `app.json` `orientation: portrait` also limits iPad multitasking                                                                                                                                                                                                                   | 2.2, 2.3                                    |
| K9  | **Notes tab is an empty placeholder**             | `app/coach/(notes)/notes.tsx` renders a static `<Empty>`                                                                                                                                                                                                                                                                                                                                              | 13.2                                        |
| K10 | **Entry points to disabled modules**              | Wallet / Orders / Help requests rows unconditional (`components/commerce/shortcuts.tsx`, financeOps off); "Who viewed my child's data" unconditional (`app/safety/index.tsx`, `/safety/access` mapped to `pickup` not `accessLog`); Front desk gated by `useCan` only (`front-desk-entry.tsx`, frontDesk off); Award card gated by server `can.awardSpecial` only (`enrollment-card.tsx`, awards off) | 13.1, 13.3                                  |
| K11 | **Pay button with card payments off**             | `app/invoices/[id].tsx` renders "Pay …" for every payable invoice; `pay-split` then says "Card payments aren't set up"                                                                                                                                                                                                                                                                                | 13.4                                        |
| K12 | **Seed gaps**                                     | `services/platform/identity/tenancy/src/database/seeders/dev-seed-world.seeder.ts:266` first name fallback "Guardian"; `:399` "Today's session"; athletes not eligible; no card ratings; empty progress                                                                                                                                                                                                                                             | 4.1–4.4                                     |
| K13 | **Offline queue not built**                       | BACKLOG 4.10; banner says "You're offline" even when only the API is down (BACKLOG 0.5)                                                                                                                                                                                                                                                                                                               | 16.1–16.3                                   |
| K14 | **Push not end to end**                           | BACKLOG 4.4; no unregister on sign-out (K1); deep-link routing untested                                                                                                                                                                                                                                                                                                                               | 16.4–16.6, 14.2                             |
| K15 | **Biometric lock untested, no privacy cover**     | `lib/biometrics.tsx` exists; no app-switcher cover                                                                                                                                                                                                                                                                                                                                                    | 16.7, 16.10                                 |
| K16 | **Universal links not served**                    | BACKLOG 4.3; AASA / assetlinks not on academorix.com; signed-out deep link is not resumed after sign-in                                                                                                                                                                                                                                                                                               | 16.8–16.10                                  |
| K17 | **Dynamic type / contrast**                       | `heroConfig.textProps.maxFontSizeMultiplier: 1.4` caps text below XXL; no contrast audit                                                                                                                                                                                                                                                                                                              | 9.3, 9.5, 17.2                              |
| K18 | **Lists not virtualised, images not cached**      | 0 `FlatList`/`FlashList`; avatars via plain `Image`                                                                                                                                                                                                                                                                                                                                                   | 16.11–16.13                                 |
| K19 | **Onboarding links to missing security routes**   | `app/onboarding.tsx:76-77` → `/security/passkeys`, `/security/two-factor` (no route; BACKLOG 4.1)                                                                                                                                                                                                                                                                                                     | 13.5                                        |
| K20 | **Test debt**                                     | 0 `testID`s; fixture-era flows; `subflows/sign-out.yaml` taps "Me" (family has "Family"); E2 hits the off messages module on staging                                                                                                                                                                                                                                                                  | 5.1–5.6, 7.1–7.4                            |

## Data Model

No new tables. Seed changes only (`services/platform/identity/tenancy/src/database/seeders/dev-seed-world.seeder.ts`, `services/platform/service-kit/seed`).
Account deletion adds a deletion request state on the identity side (task 15.1 decides: Better
Auth `deleteUser` with a 30-day grace, the person registry row anonymised, tenant data handled
by each owner's retention rules — messages 7y/2y, ledger kept).

## Correctness Properties

1. **Inventory completeness** — the set of routes in the inventory equals the set of screen files
   under `apps/academorix/mobile/src/app`. _Validates: 1.1, 1.3_
2. **Width, not device** — for every width w, `breakpointFor(w)` decides the layout; a 13" iPad
   in ⅓ Split View renders the compact layout. _Validates: 2.2, 2.6_
3. **Direction after one restart** — after `setLocale(ar)` and one automatic restart,
   `I18nManager.isRTL === true` and the first tab is on the right. _Validates: 3.2, 3.6_
4. **Catalogue parity** — keys(ar) = keys(ru) = keys(en). _Validates: 3.5_
5. **No literal UI text** — the literal scanner finds 0 user-visible string literals outside
   `t()`. _Validates: 3.4, 5.1_
6. **No dead entry** — for every off module m, no rendered Entry Point targets a route r with
   `moduleForPath(r) = m` (checked by the sweep plus a unit test over entry components).
   _Validates: 10.1, 10.4_
7. **Pay implies payable** — the Pay button is rendered only if `cardPayments = ready` or
   wallet usable > 0. _Validates: 10.3_
8. **Session isolation** — after sign-out(A) → sign-in(B), every query key in the cache was
   fetched with B's session, the push device is registered to B only (or none), and no device key
   scoped to A remains. _Validates: 12.1–12.4_
9. **Journey idempotence** — every journey can run twice in a row on the same seed (writes use
   unique names or revert their own change). _Validates: 6.2, 6.6_
10. **Secrets never in artefacts** — no flow, baseline, log or artefact contains the value of
    `DEMO_PASSWORD`. _Validates: 9.4_
11. **Deep link resume** — opening any inventory deep link signed out, then signing in, lands on
    that route (or Coming soon). _Validates: 18.3, 15.1_

### Requirement coverage

| Requirement | Properties | Tasks                       |
| ----------- | ---------- | --------------------------- |
| 1           | 1          | 1.1, 1.2                    |
| 2           | 2          | 2.1–2.5, 7.6, 7.10          |
| 3           | 3, 4, 5    | 3.1–3.8, 7.8, 17.3          |
| 4           | —          | 7.10, 9.3, 9.4, 9.5, 17.2   |
| 5           | 5          | 3.3–3.6, 5.1–5.6, 9.4, 17.1 |
| 6           | 9          | 4.5, 7.1–7.11               |
| 7           | —          | 7.10, 9.1–9.3               |
| 8           | —          | 10.1–10.3                   |
| 9           | 10         | 11.1–11.5                   |
| 10          | 6, 7       | 7.4, 7.9, 13.1–13.4         |
| 11          | —          | 5.2, 7.3, 13.5              |
| 12          | 8          | 7.7, 14.1–14.4              |
| 13          | —          | 4.1–4.5                     |
| 14          | —          | 16.1–16.3, 17.4             |
| 15          | 11         | 14.2, 16.4–16.6             |
| 16          | —          | 15.1–15.4                   |
| 17          | —          | 16.7, 16.10                 |
| 18          | 11         | 16.8–16.10                  |
| 19          | —          | 16.11–16.14                 |
| 20          | —          | 2.5, 11.4, 19.1, 19.2       |

## Error Handling

- A flow whose seed prerequisite is missing fails at its first `extendedWaitUntil` with a
  `label:` naming the data (Requirement 6.6) — not deep in the flow.
- A flow that lands on `comingSoon.root` unexpectedly fails with "module off in this build".
- Screenshot diffs over threshold fail the job but still upload; a human updates baselines.
- Contract specs distinguish `not_available` (module off: skip with reason) from errors (fail).
- CI never retries a failed journey more than once (flake budget), and a retry that passes is
  reported as flaky in the job summary.

## Testing Strategy

| Level    | Tool                                    | What                                                                                                                          | Where                                     |
| -------- | --------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- |
| Unit     | vitest (`apps/academorix/mobile/vitest.config.ts`) | `lib/layout`, `lib/modules` entry gating, session sign-out clears (mock SecureStore, push), Pay-button predicate, i18n parity | `4ac8364c97:apps/mobile/lib/*.test.ts`               |
| Static   | node scripts in `verify.yml`            | route inventory drift, literal-string scan, catalogue parity                                                                  | `apps/academorix/mobile/scripts/`                    |
| Contract | Playwright (no browser)                 | data each screen needs, isolation negatives                                                                                   | `apps/academorix/journeys/src/__tests__/mobile-contract/`              |
| Journey  | Maestro                                 | J1–J6, E1–E4, Coming-soon sweep, screenshot tour                                                                              | `apps/academorix/mobile/__tests__/maestro/journeys/`          |
| Visual   | pixelmatch                              | baselines per device/locale/theme                                                                                             | `apps/academorix/mobile/__tests__/maestro/baselines/`         |
| Manual   | Device Checklist                        | Split View, VoiceOver, XXL, Face ID, push, camera, Apple Pay, real iPad                                                       | design § Manual matrix, `apps/academorix/help/src/internal/runbooks/testing.md` |

### Manual matrix (Device Checklist groups)

| Group                                  | Device                 | Steps                                                                                           | Who                        |
| -------------------------------------- | ---------------------- | ----------------------------------------------------------------------------------------------- | -------------------------- |
| M1 Split View                          | physical iPad 11"/13"  | every tab of each persona at ½ and ⅓; Slide Over; rotate during a sheet                         | human                      |
| M2 VoiceOver                           | iPhone + iPad          | sign-in, each tab, register, pay sheet, pickup code, settings; rotor headings; sheets announced | human                      |
| M3 XXL + Bold Text + Increase Contrast | iPhone                 | each tab, invoice, register, settings                                                           | human                      |
| M4 Arabic + Russian read-through       | iPhone + iPad          | every `A` route screenshot reviewed by a reader of the language                                 | human (owner / translator) |
| M5 Face ID, push, camera, Apple Pay    | iPhone (TestFlight)    | `apps/academorix/help/src/internal/runbooks/testing.md` § Physical-device-only checks                                                 | human                      |
| M6 Offline                             | iPhone (airplane mode) | register + RSVP offline, reconnect, conflict                                                    | human (task 17.4)          |

### Out of scope for automated testing

Split View and Slide Over (Maestro cannot resize windows), VoiceOver reading order, real Face ID,
real push delivery through APNs, Apple Pay, camera capture.

## Open Questions

1. Does the EAS `maestro` job support selecting an iPad simulator and passing `-e` variables? If
   not, the iPad run is GitHub-only (task 11.2 decides).
2. `app.json` `orientation: portrait` with `supportsTablet: true`: keep phones portrait-only but
   allow all iPad orientations (needed for Split View without `UIRequiresFullScreen`)? Owner.
3. Account deletion policy: grace period, what is kept for legal/ledger reasons, who is told
   (academy owner). Owner + lawyer (BACKLOG 1.9).
4. Russian: machine translation reviewed by a native speaker, or a translator from the start? Owner.
5. Should the Notes tab be removed for the pilot (fast) or get a minimal notes read model (spec)?
   Owner; task 13.2 defaults to hiding it.
