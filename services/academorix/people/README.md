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

## Own login and the 18th-birthday handover (ACA-2775)

Behind the platform flag `identity.athleteOwnLogin` (on in development and staging, OFF in
production until the handover notices and screens have their board, ACA-2786, and the staging run;
`own-login-gate.ts`). Off, or a flag store that can't be read: every endpoint below answers
not_found, an `athlete_self` invite can't be accepted, the job does nothing and safety keeps the
guardian as the consent decider. Legal v2.2 T04 (ACA-2550).

**Invite** (`own-login-invites.ts`). `POST /people/athletes/:athleteId/own-login-invite` — staff
with `athletes.edit` at the athlete's scope, or one of the athlete's active guardians, invites the
athlete to a login of their own (`athlete_self`). Refused under the academy's
`minor.ownLogin.minAge` (13 to 18, never under 13; checked on the academy's own day), for an athlete
who already has a login or has left, for an address that is one of the athlete's guardians (or the
sender) and for a login another athlete has. An adult's invite goes out at once; a guardian sending
a minor's invite gives the guardian's yes by sending it; a minor's invite from staff waits
(`awaiting_approval`: no email, no usable token) and the active guardians are asked.
`GET /people/own-login-approvals` lists what waits for the caller (their own children only);
`PUT /people/own-login-invites/:id/approve` and `/refuse` are the guardian's own act (never a
support session, an API key or a job), re-check the age, and mint a fresh token on approval. One
open own-login invite per athlete. The accept is the family invite's (`PUT
/people/invites/:id/accept`): the invited account only, the date of birth on the record, the age
rule again; it links `athletes.user_id` (the `self` relation) and adds the athlete membership. The
login is a full account of its own (passkey or emailed code), never a guardian's.

**Handover** (`handover.ts`, cron `people-athlete-handover`, hourly). Each academy on its own
calendar day (its zone from tenancy, else UTC). 1 to 30 days before the 18th birthday the athlete
(with a login) and the active guardians are told once (`athlete_handovers` stage `notice`); a
guardian of an athlete with no login is asked to send one. On the day (or the first run after it)
every guardian link becomes `former` (no default access: only `active` reaches the record), each
goes out as `guardian-linked` `unlinked`, `athlete-handed-over` tells messaging to end the guardian
copy on the athlete's threads (a sibling who is still a minor keeps it), an own-login invite still
waiting for a guardian's yes goes out without it, safety makes the athlete the consent owner
(`requireConsentDecider`), and the athlete and former guardians are told. One row per athlete and
stage (primary key) makes a rerun a no-op; `completed_at` is set only after the notices and events
went out, so a run that died after its commit finishes them next time (stable dedupe keys). A
guardian staff add after the handover starts `former`. `athletes_handover_tenants()` (migration 28)
returns tenant ids only, under the bypass for that one statement.

**Re-share.** `GET /people/me/former-guardians` and `PUT /people/me/former-guardians/:userId/share`
(`[]`, `["payments"]` or `["everything"]`): the athlete themself, in their own session, after their
own handover. `payments` lets a former guardian pay (`payerAllowed`) and see nothing else;
`everything` makes the link `active` again; consents stay the athlete's. Audited
(`guardian_link.shared`), the guardian told. `GET /people/handover/without-login` lists adults
handed over with no own login yet for staff (`athletes.edit`) to invite.

Audit: `athlete_login.invited` / `approved` / `refused` / `linked`, `athlete.handover_notice`,
`athlete.handed_over`, `guardian_link.shared`, messaging `messaging_guardian_copy.ended` (ids,
statuses and counts only). Threat models in the headers of `own-login-invites.ts` and
`handover.ts`. Tests: `own-login-invites.test.ts`, `handover.test.ts` (fixed clock, idempotent
rerun, isolation), messaging `handover.test.ts`, safety `adult-consent-owner.test.ts`, the domain
rules in `packages/academorix/domain/src/core/safety/__tests__/handover.test.ts` and `messaging/handover.test.ts`.
Screens: the accept is the `AuthInvite` board (mobile `join/[token]`, which already asks the date
of birth for `athlete_self`); the staff invite, the guardian approval and the handover screens wait
for their board (design first, ACA-2786).

## A guardian helps a minor back into their login (ACA-2776)

Behind the platform flag `identity.guardianLoginHelp` AND `identity.athleteOwnLogin` (both on in
development and staging; `identity.guardianLoginHelp` OFF in production until the family app's
flow has its board, ACA-2786 item 3, and the staging run; then a kept kill switch, in no all-on
list). Off, or a flag store that can't be read: the endpoint answers not_found, and identity's half
reads the flag again on its own.

`POST /people/athletes/:athleteId/own-login/help` (`own-login-help.ts`) with
`{ removePasskeys?, sendTo?: { channel: "email" | "phone", value } }` and an `Idempotency-Key`. One
of the athlete's guardians, in their own session after a fresh step-up of their own (an emailed
code counts for a member), helps a minor with a login of their own back in:

- every session of the athlete's own login ends (always);
- the athlete's passkeys go when asked (and every trusted device with them);
- a new sign-in invite (`athlete_self`, to the login the athlete already has, the guardian's yes
  on it) goes to the address or the VERIFIED number that login already holds, which the guardian
  types to confirm. A new address is never set: the guardian never sees or sets the athlete's
  credentials. Identity refuses a value that is not the account's before anything changes. By
  text (`family_invites.channel` `sms`, migration 29) the invite goes as a text only; when the
  academy's invite texts are off none goes and the answer says so (`inviteNotSent`), the invite
  withdrawn. Accepting it re-links nothing (no `athlete_login.linked` line, no "own login ready"
  notice).

Refused, one value-free answer each: a support session, an API key or a token that is not the
guardian's own; no fresh step-up (`step_up_required`); anyone who is not an ACTIVE guardian of this
child (staff, a coach, a guardian of another child, a former guardian, another academy: not_found,
the same as no such athlete); an athlete who has left; an athlete of 18 or older on the academy's
day, or handed over (`people_login_help_adult`); a guardian the academy recorded without parental
authority (`guardian_links.parental_authority`, migration 29, set by staff beside the custody note
through `PUT /people/athletes/:athleteId/guardians`, staff only, never shown to a family;
`people_login_help_no_parental_authority`); an athlete with no own login yet
(`people_login_help_no_login`: send the own-login invite); a login used beyond the athlete's own
account (identity `identity_athlete_help_account_wide`: the academy helps with that one).

Every other active guardian of the child is told (`own_login_helped`, naming only this child's
first name), the athlete is told in their inbox (`own_login_helped_self`, read on their next sign-
in), the act is audited (`athlete_login.helped`: counts and the channel word, never an address or
a number), shown in the family's access log (safety `recordLoginHelp`, `login-help-access.ts`), and
identity records `athlete_login.helped` (or `athlete_login.help_refused`) on the athlete's account.
Threat model in the header of `own-login-help.ts` and identity `athlete-login-help-rule.ts`. Tests:
`own-login-help.test.ts` (Encore, written: the acceptance tests, every refusal, the confirm that is
not the account's changing nothing, replay, isolation, RLS fail-closed), the domain rules in
`packages/academorix/domain/src/core/safety/__tests__/login-help.test.ts` and identity
`athlete-login-help-rule.test.ts` (pure, run). Screens: the family app's flow (a "Help with their
login" action on the child, the step-up, the confirm field, the result) waits for its board (design
first, ACA-2786 item 3); the server is complete.
