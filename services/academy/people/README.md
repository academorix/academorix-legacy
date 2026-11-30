# people

Athletes and the families around them, and the enrollment / CRM pipeline that brings them in.
Rules come from `@academorix/domain` (`athletes.ts`, `athlete-drafts.ts`, `enrollment/*`); this
service maps them onto rows. The behaviour reference is `packages/academorix/api/src/fixtures/athletes.ts`
and `enrollment.ts`; their tests are ported to `athletes.test.ts`, `enrollment.test.ts` and
`archive.test.ts`.

## Files

| File                                            | What                                                                                                                                                                |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `entities.ts`, `migrations/1_people.up.sql`     | 22 tables (20 tenant-owned, RLS ENABLE + FORCE; `sweep_schedule` and `family_invite_inbox` global by design, ids only)|
| `access.ts`                                     | who the caller is to an athlete: staff (iam permission at the athlete's scope), guardian / coach / self (`own-children`, `own-teams`, `self` via people's own rows) |
| `views.ts`, `wire.ts`                           | rows → read models (field-for-field the `@academorix/api` contract, checked in `lib/contracts.test.ts`)                                                             |
| `core.ts`                                       | shared writes: home scope, guardian resolution (identity account reuse), links + consents, enrollment rules, events                                                 |
| `athletes.ts`                                   | list / page / profile / timeline, atomic create, edit, lifecycle, bulk, CSV import, archive                                                                         |
| `guardians.ts`, `documents.ts`, `placements.ts` | guardian links + consents + preferences; document records (verify / reject / replace); enroll, end, transfers, previews                                             |
| `family.ts`                                     | the family's children + household (scoped by guardian links)                                                                                                        |
| `crm/*`                                         | leads + trials, registrations, waitlists + offers, the scheduled sweep                                                                                              |
| `guests.ts`, `migrations/14_guest_visits.up.sql` | guest / tourist athletes (spec 058 E.21): `POST /people/athletes/guest` registers a visiting child with consents and a visit window (`guest_visits`, RLS ENABLE + FORCE); internal `guestAthletesInternal` tells scheduling who is a guest today |
| `internal.ts`                                   | read-model sync (teams, trial sessions), roster / summaries / relationships for other services                                                                      |
| `subscriptions.ts`                              | `scope-changed`: rewrite `scope_path` on moves, remember the tenant root                                                                                            |

## Endpoints

Athletes (`/people/athletes…`): `GET /people/athletes` (adminAthletePage), `GET /:id`
(adminAthlete), `GET /:id/profile` (mobile athlete: staff, guardian, coach, self), `GET /:id/timeline`,
`POST /people/athletes` (createAthlete), `PATCH /:id`, `PUT /:id/status`, `POST /people/athletes/bulk`,
`POST /people/athletes/import` (dry run or commit), `POST /people/archive/athletes`.
**Plan limit**: creating, importing (all or nothing) or reactivating an athlete checks the
academy's plan (`tenancy.planLimits`; Free stops at 5 non-archived athletes; paid plans bill
extra athletes and never block) under a per-tenant advisory lock — `plan-limits.ts`.
Guardians: `PUT /people/athletes/:athleteId/guardians`, `DELETE …/guardians/:userId`,
`PUT …/consents`, `PUT …/preferences`. Documents: `POST /people/athletes/:athleteId/documents`,
`PATCH /people/documents/:documentId`, `PUT …/verify`, `PUT …/reject`.
Placements: `POST /people/enrollments`, `PUT /people/enrollments/:id/end`,
`POST /people/eligibility-preview`, `GET /people/transfer-preview`, `GET|POST /people/transfers`,
`PUT /people/transfers/:id/decision`, `PUT /people/transfers/:id/complete`.
Households (console Families): `GET /people/households` — paginated (`q`, `branchScopeId`, `owing`,
`missingConsents`, `cursor`, `limit`), grouped by shared guardians (`buildHouseholds` in
`household-grouping.ts`), balances from commerce's internal `athleteBalances` (best effort).
Households need `households.view` (owner decisions 2026-10-18: owner, admin, branch manager, front
desk): `householdReach` (`access.ts`) — athletes homed under a path where the caller holds it
unconditionally; coaches and `athletes.view`-only roles (finance, medical) get `permission_denied`.
Visibility on the athlete list / page is `athleteReach` (`access.ts`): athletes
homed under a path with `athletes.view` unconditionally, plus athletes placed on a team the
caller holds a `coach` / `head_coach` grant on (`lib/coach-scope.ts`).
Family: `GET /people/family`, `GET /people/family/enrollment`.
CRM: `GET|POST /people/leads`, `GET|PATCH /people/leads/:id`, `PUT /people/leads/:id/stage`,
`POST /people/leads/:id/activities`, `POST /people/leads/message`, `GET /people/trial-sessions`,
`POST /people/leads/:id/trial`, `PUT /people/trial-bookings/:bookingId`,
`GET /people/registration-options`, `POST|GET /people/registrations`, `GET /people/registrations/:id`,
`PUT /people/registrations/:id/decision`, public (no sign-in, by design):
`GET /people/public/:tenantId/registration-options`, `POST /people/public/:tenantId/registrations`.
Waitlist: `GET|POST /people/waitlist`, `PUT /people/waitlist/:entryId/remove`,
`POST /people/waitlist/:entryId/offer`, `POST /people/waitlist/run`, `GET /people/offers`,
`PUT /people/offers/:offerId/withdraw|extend|respond`.

Every write takes `Idempotency-Key` and publishes `audit-recorded`.

## Events

Published (`events.ts`, all v1): `athlete-registered` (commerce creates the first membership +
invoice when `membership` is set), `enrollment-changed` (started / ended), `guardian-linked`
(iam grants / revokes the guardian role; identity membership is requested synchronously),
`offer-changed` (notifications), `lead-message-requested` (notifications delivers).
Consumed: `scope-changed` (tenancy).

## Scheduled

`people-enrollment-sweep` (every 5m → `sweep`): visits tenants due in `sweep_schedule`; expires
lapsed offers, auto-offers freed places to the next in line, completes approved transfers whose
date has come. Writes that set a deadline or free a place mark their tenant due.

`people-facts-sweep` (every 2m → `sweepOwedFacts`): `athletes.facts_seq` is raised in the writer's
transaction (triggers), `facts_published_seq` after a successful `athlete-updated` publish; the
sweep republishes athletes where the first is ahead (a crash between commit and publish, a scope
rebase that died after commit), so a photo-consent withdrawal is never lost. It finds the tenants
from the partial index (`athletes_owing_facts_tenants()`, no marker table) and a row that keeps
failing is skipped for the rest of the run.

`people-registration-kit-relay` (every 1m → `relayRegistrationKitReversals`, ACA-1912): puts back
the kit of a declined or withdrawn registration. The decision only commits a row in
`registration_kit_outbox` (migration 25), so it is never refused because commerce is down; the
relay asks commerce's idempotent `reverseRegistrationKit` under the row's key, retries with
backoff (30 s doubling, capped at an hour) and after the tenth failure (or one refusal no retry can
change) dead-letters the row and raises the `people.kit_reversal_dead_letter` alert (ids only).
Academies are found through `registration_kit_outbox_due_tenants()` (tenant ids only); done rows go
after 30 days.

Follow-ups (ACA-1912, 30 Nov, migration 26): a hand-out arms a guard row (phase `hand_out_guard`)
and marks `registrations.kit_state` attempted before commerce takes stock, and removes the guard
once commerce answered (staging its own put-back if the request closed meanwhile); a hand-out that
died in between leaves the guard, which the relay runs after a 15-minute hold (it puts the kit
back if the request is closed, and finishes without calling commerce if it is still open). A
decline or withdrawal stages no row when `kit_state` is `none` (no hand-out was ever started).
The column defaults to NULL ("not decided yet", read as unknown, never as issued, and a decline on
NULL still stages its row); every create path sets `none` explicitly.
A dead letter is re-queued by `POST /people/registrations/:id/kit/put-backs/retry`
(`workflows.manage`) or, for a platform operator, the Support Service's
`POST /support/operator/jobs/kit-put-backs/:registrationId/retry` (internal
`opsRetryRegistrationKitPutBack`, which finds the academy through
`registration_kit_outbox_tenant_of()`).

## Read models (interim)

`team_refs` (structure owns teams, seasons, age rules, windows; commerce owns plans) and
`trial_sessions` (scheduling owns sessions) are written by `people.syncTeam` and the
`trial-session-changed` subscription. The first
membership, invoice and `payLink` come from commerce; `membership` / `invoice` in the create
result are null and `offer.payLink` stays null until commerce reports the invoice back.

## Tests

`encore test people/` — `isolation.test.ts`, `migrations.test.ts`, `athletes.test.ts`,
`enrollment.test.ts`, `archive.test.ts` (the fixture tests, ported). `testing.ts` builds a
test academy through the real endpoints with synthetic AuthData. Zero secrets.

## Rosters (BE-2, 2026-09-30) — `rosters.ts`

`GET /people/rosters?seasonId=` · `POST /people/rosters/entries` ·
`PATCH /people/rosters/entries/:enrollmentId` · `PUT /people/rosters/entries/:enrollmentId/end` ·
`GET /people/teams/:teamId/roster`. Eligibility is medical's clearance STATUS word only; staff
names from tenancy's team snapshots; add / end go through `enrollAthlete` / `endEnrollment`.

## Held family invites (backlog J6)

`importAthletes` and `importGuardians` take `holdInvites: true`: the guardian's link is created
`pending_claim` and the family invite is created with status `held` (migration
`13_family_invite_held`): no email, no usable token. `POST /people/invites/send-held`
(`guardians.manage` on each child; up to 100 per call, optional `athleteIds`) mints a fresh
link for each, sends the same email as a resend and audits `family_invite.sent`. A held invite
can also be resent or revoked one by one.
