# Oversight API (contract for `services/oversight`)

Status: contract, demo adapter and HTTP adapter exist; the backend does not. This file is the backend's brief
(the plan, order and effort are `apps/academorix/docs/src/internal/oversight/backend-brief.md`). It grows with the Oversight web app
(`apps/oversight`).

- Contract: `packages/oversight/api/src/contracts/*` (`OversightApi`).
- Demo adapter: `@academorix/oversight-api/fixture` (sample world, behaves like the server).
- HTTP adapter: `@academorix/oversight-api/http` (built from the route table and tested against the mock server;
  never run against a real server, because `services/oversight` does not exist). What it must send and what the
  service must answer is the **route table** `src/http/routes.ts` (section 7.9), from which the tables of section 4 and
  `apps/academorix/docs/src/internal/specs/oversight-api.openapi.json` are generated.
- Mock server: `@academorix/oversight-api/http/mock-server` (`createMockServer`, `createMockFetch`): the fixture
  answering the HTTP form of every call, for the adapter's tests (section 7.9).
- Contract tests: `packages/oversight/api/src/core/fixture/__tests__/contract.test.ts`, written against
  `OversightApi`. They run on the fixture adapter today; add the HTTP adapter to `ADAPTERS` when the
  service exists, pointed at an environment seeded with the same sample world.
- Screens use only the hooks of `@academorix/oversight-api/react`.

Product background: the design canvas "Academorix command centre" and its study files (concept,
privacy and law, model). Nothing here is legal advice; the lawyer questions of the study stand.

## Contents

Every domain of `OVERSIGHT_DOMAINS` has one section of section 4 (its `VITE_OVERSIGHT_DATA_<DOMAIN>`
switch) and, where the demo adapter invents something, one of section 5. The number of calls is
`OVERSIGHT_METHOD_DOMAINS`; `src/contract.registry.test.ts` keeps this list, the registry and the
adapter in step. How a call travels (headers, errors, paging, keys, revisions, cancellation) is
section 7, "Wire protocol". The table is generated from the route table (see "The generated parts" in section 4).

<!-- gen:routes:start contents -->
| Domain | Calls | Writes |
| --- | --- | --- |
| SESSION (sign-in, passkeys, invitations, step-up, the official's devices, live status and changes) | 36 | 15 |
| OVERVIEW | 4 | 0 |
| MAP (coverage, drawn areas and the map rules are in this domain) | 9 | 2 |
| ENTITIES | 2 | 1 |
| ACADEMIES (registration applications, compare and the score guide are in this domain) | 18 | 5 |
| INSPECTIONS (the field app and the corrective actions are in this domain) | 66 | 38 |
| CASES (appeals and the ladder are in this domain) | 13 | 7 |
| SAFEGUARDING (the referral hand-off is in this domain) | 5 | 2 |
| REPORTS (schedules, runs and deliveries are in this domain) | 13 | 7 |
| REQUESTS | 9 | 5 |
| REGISTER | 3 | 0 |
| PORTAL (the import API guide, the portal's session and its appeals) | 12 | 3 |
| ASSISTANT (runs: start, poll, stop) | 6 | 4 |
| SETUP | 2 | 1 |
| ACCESS (the approvals engine, section 9, is in this domain) | 23 | 11 |
| AUDIT | 7 | 4 |
| SETTINGS (API keys, the directory, provisioning, boundary imports and connection tests are in this domain) | 38 | 26 |
| STANDARDS | 13 | 5 |
| EVIDENCE | 6 | 3 |
| ALERTS (the rules and their editing are in this domain) | 7 | 4 |
| ONBOARDING (beta gate, request, invitation, sign-in help, pilot set-up, plan and quote) | 15 | 10 |
| ACADEMY SIDE | 34 | 20 |
| ACADEMY RECORD (licence, documents, facilities, what an academy shares) | 6 | 3 |
| PARTICIPATION (the pathway view) | 2 | 0 |
| CALLS (the call state machine, section 10.1) | 9 | 6 |
| FILES (section 8.1) | 6 | 5 |
| EXPORTS (section 8.2) | 5 | 4 |
| **All** | **369** | **191** |
<!-- gen:routes:end -->

## 1. Rules that hold for every endpoint

1. **The authority, the official, their reach and what they may do come from the session, never from
   a request** (AGENTS.md rule 10). No request carries an authority id, a role or a permission. In
   production the host name selects the authority; the session selects the official.
2. **Outside reach is `not_found`.** An office, an area or a record outside the official's reach
   answers `not_found` with the same message as an id that does not exist (no existence leak).
   `scope` on a read is a view filter: an office id or an area id, honoured only when all of it is
   inside reach.
3. **Privacy is decided by the server.** Counts of children arrive as `Count`, rates as `Rate`,
   per-academy safety counts as `BandedCount`. A screen prints what arrives and never computes
   suppression. The floor and the rate base come from the authority's profile (section 3).
4. **Capabilities are answers, and the server enforces them.** `session.can.*` and per-row flags
   (`canOpen`, `restricted`) say what the official may do. A screen hides what is false and never
   derives it from the role name. Hiding is presentation: a call for a section the official's role
   does not include answers `permission_denied`, whatever the app shows.
5. **Writes are idempotent.** Every write carries `idempotencyKey`; a replay returns the first
   result and changes nothing. Writes are audited server-side. The key is made per user intent and
   kept across retries; edit-like writes also carry a `revision` (section 7).
6. **Errors** use the `@academorix/api` model (Encore codes): `unauthenticated`,
   `permission_denied`, `not_found`, `invalid_argument` (with field details), `failed_precondition`
   (with a stable `reason`), `aborted`, `resource_exhausted`, `unavailable`.
7. **Lists** are cursor pages: `{ items, nextCursor?, total }`, `limit` at most 100. Filtering and
   sorting happen on the server.
8. **No live query into an academy.** Every read is served from the authority's own store, fed by
   each academy's figures job in the same regional cell (study 03, section 11).
9. **A named adult carries how they are drawn.** Every shape that names an adult (`OfficialRef`,
   the session's and the demo's official, `AcademyStaffMember` and the staff under `attention`,
   `AcademyPerson`, `RecordAdult`, the portal's `owner`) has a
   `picture: { kind: "photo", seed, src, verified } | { kind: "drawn", seed }` (level B, as the
   name is). `seed` is the person's **stable id**: one per person, the same on every answer, so
   the same person is the same face on every screen. `photo` is only ever the person's
   **approved official photo**, with `verified: true`; its `src` is a short-lived **signed URL
   from the files service** (the derived, EXIF-free variant), never a public URL and never the
   original upload. Until a photo is approved the answer is `drawn` and the app picks one of its
   drawn characters from `seed` (`characterIndex(seed)`, exported by the package); a drawn
   picture has no file of its own and never carries the verified mark. The server spreads the
   seeds of one list (an academy's people, the officials) so two people of one list do not share
   a character while the pool allows. `picture` is absent only for a person the server could not
   place, and then the app shows initials. No shape of this contract carries a picture of a
   child, and none may be added.

## 2. Privacy levels

| Level | What | Who |
| --- | --- | --- |
| A | Public register facts: academy name, licence number and status, sports, areas | anyone |
| B | Compliance status and the evidence an academy sent; adults (staff, officials) by name | officials by role |
| C | Aggregated counts and rates, suppressed at source | officials by role |
| D | One named record, only inside an approved request view | the requester, after a second approval |

Never at any level: safeguarding cases, medical data, messages, pickup people, photos of children.
No response of level A to C has a field that could hold a child's identity (tested).

Suppression (level C), applied before a figure leaves the academy's context:

| Type | Rule |
| --- | --- |
| `Count` | under the profile's `minCount`: `{ kind: "suppressed", reason: "floor" }`; when exactly one cell of a row or column is hidden, the next smallest is sent as `reason: "secondary"` |
| `Rate` | `{ kind: "tooFew" }` when the base is under the profile's `rateBase`, **and whenever the rate would give a hidden count back**: the part, or the rest of the base, is under the floor (0 and the whole base name nobody and are shown), or the cell the rate describes was hidden, by the floor or by secondary suppression |
| `BandedCount` | per-academy safety counts: a band around the authority's own floor (`none`, `under`, `atLeast`, with the `floor`) for everyone but the safeguarding role, who receives the exact count of alerts (never of cases) |

The rules are code both sides run, so they live in a package and not in the fixture or in a service
(ADR 0010): `@academorix/oversight-api/privacy` (`src/privacy/`) holds suppression (`privacyFor`: floor,
secondary suppression, rate base, banding), reach (`resolveReach`, `areasInReach`, `inReach`: all, offices,
areas with everything under them, sports) and the refusal of a person in free text (`holdsAPerson`,
`refuseAPerson`, reason `person_in_text`). It is pure and dependency-free (a test holds it to that); the fixture
imports it and `services/oversight` imports the same module.

A filter that would isolate a suppressed group is **a refusal drawn as an answer, never an error**: the
participation view (the one call that takes filters over counts of children) answers the last view it can
show (`applied`) and `refused { reason: "group_too_small", asked, widen[] }` with up to two ways to widen it,
because the screen draws that state (board CcParticipation) and an error cannot carry the ways. No call raises an
error for it, so there is no `suppressed_group` reason: it was registered before the participation domain existed
and was removed from the reason table, the error codes and ADR 0061 (decision of 16 Nov 2026). Exports carry the
same suppression.

Open for the DPO before the backend is built: safety counts that are not counts of children as
such (concerns raised, referrals, incidents, emergency alerts) are plain numbers today, and at a
single area they fall to 0, 1 or 2. Whether they need a floor or banding below a certain scope is
undecided.

## 3. Jurisdiction profile

Oversight runs for any jurisdiction. The contract names no country, kind of area, national identity
scheme, currency or emergency number; each authority brings them in `JurisdictionProfile`, sent in
`getSignInContext` (public) and in the session. Screens read wording and structure from it, the way
the academy product reads sport wording from `sport(key)`.

Sports are the domain registry's, not Oversight's own: `SportKey` is the `@academorix/domain` type (ten
sports and `generic`, the registry's fallback, which Oversight words as "Other sports"), `SPORT_KEYS` is
its list (`src/sports.ts`, held to `SPORTS` by `sports.test.ts`) and no screen or fixture writes a list of
its own. Names come from the catalogue (`oversight.sport.<key>`, fifteen languages) with the registry's
name as the fallback; a sport's own words (`terminology`) are the domain's and are never copied.

| Field | Meaning |
| --- | --- |
| `country` | ISO 3166-1 alpha-2 |
| `levels[]` | the levels of the jurisdiction's geography, widest first, each with its own label ("Emirate"; "Region", "District") |
| `areas[]` | every area: `{ id, level, parentId, name, centre }`. Maps, figures and suppression work on areas. Names are `LocalizedText`: a map keyed by language tag, English always present |
| `organisation` | the authority's word for a unit ("Office") and its offices `{ id, name, areaIds[] }`. Offices are organisation, not geography: an authority may reorganise them without the map changing |
| `terms` | which preset word the law uses: licence / registration / accreditation; inspection / audit / visit; case / enforcement; warning / formal notice; the band words (standards or compliance set) |
| `termOverrides?` | the authority's own word for a term when no preset fits; wins over the preset |
| `minCount`, `rateBase` | the suppression floor (never under 6) and the base a rate needs (default 20) |
| `emergencyNumbers[]` | number and label |
| `signInMethods[]` | `{ key, kind: national_id / saml / oidc / passkey, label }`, by key only |
| `languages[]`, `calendars[]`, `timeZone` | languages offered, calendars (`gregory`, optionally a second), the authority's clock |
| `fineCurrency` | ISO 4217, for fine references |
| `appealWindowDays` | `{ warning, fine, measure }`: days an academy has to appeal a step, counted from the day the step is issued (NYSA: 14, 14, 30; owner decision of 15 Nov 2026: a fine is appealed within 14 days). Read wherever a deadline to appeal is worked out or printed; never a literal in a screen or a message |
| `appealDecisionDays` | days the appeal committee has to decide, counted from the filing (30) |
| `enforcement` | `{ measureMaxMonths { pause, suspension, ban }, fineSchedule { minMinor, maxMinor, repeatMultiplier, repeatWithinMonths, capMinor } or null }`: the authority's own limits, shown on the ladder page |
| `dataRegion` | where the authority's data is kept: a region id of the platform registry (ADR 0046: `uae`, `ksa`, `bhr`) and its name, never free text |
| `map` | default centre and zoom |
| `sports`, `ages` | the jurisdiction's sports and age range |
| `assistant` | `{ enabled, processedIn }`: the Assistant is on only when the authority has agreed in writing to where AI may process its figures; `processedIn` says where, in the authority's own words |

The words for each preset term live in the i18n catalogue (`oversight.term.<term>.<choice>.*`, with
their forms); the app fills them into every message.

Contract tests: the second sample authority differs from the first in country, levels, terms, floor,
emergency number and currency; its offices do not follow its area levels; and no file of the
contract or the fixture outside the two authority definitions holds a jurisdiction's word.

Reach: `{ all, officeIds[], areaIds[], sports }`. An office brings its areas; an area includes
everything under it.

## 4. Endpoints

The route tables of this section are **generated** from the route table of the package
(`packages/oversight/api/src/core/http/routes.ts`, `OVERSIGHT_ROUTES`), which is the source of truth:
the HTTP adapter, the mock server, `services/oversight` and `apps/academorix/docs/src/internal/specs/oversight-api.openapi.json` all read
it, and `src/contract.spec-drift.test.ts` fails when any of them differs. Do not edit a table here: change the
route (or its `note`, which carries the prose of a row), run `pnpm --filter @academorix/oversight-api gen:spec`
and commit the result. "Who" lists the roles the sample world grants; the real table is the authority's own.
How the generated parts work is in "The generated parts" at the end of this section.

### SESSION (`VITE_OVERSIGHT_DATA_SESSION`)

<!-- gen:routes:start session -->
| Method | Route | Level | Who | Write | Wire | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| `getSignInContext({ host })` | `GET /public/sign-in/context` | A | public | no | 200; session none; query `host`; service tenancy | what a host name stands for, before any session: `found` with the realm (`kind` authority, name, short name, `surface`: officials, register or portal), the brand (`accent`, `logoUrl`, `logoDarkUrl`; `null` until the brand is published), the sign-in copy, the languages and default locale, the methods (`allowed`, `required`, the single sign-on buttons with label and protocol), `discovery`, the legal links, the environment and the cleaned host; or `unknown_host` with every other field `null` (a result, not a 404). **Presentation-safe only**: no jurisdiction profile, id or count (the profile is `getSession().profile`). Rate limited per address |
| `getAuthorityPrincipal()` | `GET /identity/authority/me` | B | signed-in official | no | 200; session official; service identity | the authority principal of the calling session (`principal: "authority"`, `authorityID`, `role`, `admin`, `allReach`, `officeIDs`, `areaIDs`, `sports`) and its realm; no tenant, no grants, no scope, and a tenant hint is ignored. `401` when signed out |
| `listSecurityEvents({ limit?, cursor? })` | `GET /authority/security-events` | B | an administrator of the authority | no | 200; session official; query `limit`, `cursor`; service identity | the authority's security log, newest first: sign-ins and their refusals, single sign-on changes and tests, SCIM, passkeys, sessions ended, step-ups, policy and member changes. Ids, actions and words only (an actor is an id and a role word; `counts` are numbers; `device` is the device label of a session's own events); never an address, a name or a value. Paged by cursor (`limit`, `cursor`; `total`, `nextCursor` absent on the last page). `permission_denied` for anyone but an administrator |
| `getSession()` | `GET /oversight/session` | B | signed-in official | no | 200; session official | authority, profile, official, reach, `can`, environment, server clock, open counts for the rail (`alerts`, `evidence`, `cases`, `requests` and `approvals`, the approvals waiting for this official's decision; `null` where the official may not see the queue), and `auth`: the session's own id, how it was made (`method`), whether a second factor was used, `signedInAt`, `expiresAt` (absolute), `idleExpiresAt`, `serverNow`, the three lifetimes, `authLevel` / `stepUpUntil` and a `device` summary (7.8.1). `401` with reason `session_expired`, `session_idle` or `session_revoked` once it ended |
| `startSignIn({ method })` | `POST /oversight/sign-in/start` | - | public | yes | 200; session none; body `method`; `X-Oversight-Request`, `Idempotency-Key`; service identity; provider side (not mapped by the HTTP adapter) | `method` must be one of the profile's; answers the identity provider's address. The demo adapter signs the sample official in and answers with none |
| `signOut()` | `POST /auth/sign-out` | - | signed-in official | yes | 204; session official; `X-Oversight-Request`, `Idempotency-Key`; service identity | ends this session (Better Auth's own route on the host session cookie; identity); recorded as `session.revoked` in the security log |
| `extendSession()` | `POST /oversight/session/extend` | - | signed-in official | no, no `Idempotency-Key` | 200; session official; `X-Oversight-Request`; deprecated; demo only; service identity | **Write:** no, no `Idempotency-Key`. the demo's keep-alive: a real server has none (any request touches the realm's idle timer, at most once a minute), so the HTTP adapter does not map it. Moves the demo's idle end to now plus the idle lifetime, never past the absolute end; answers the new `SessionAuth`. `401` with reason `session_idle` / `session_expired` when the session already ended |
| `signOutEverywhere()` | `POST /auth/revoke-other-sessions` | - | signed-in official | yes | 200; session official; `X-Oversight-Request`, `Idempotency-Key`; service identity | ends every **other** session of the caller (Better Auth's `revoke-other-sessions`; the current one stays); answers `{ revoked }`; recorded as `session.revoked` |
| `listMySessions()` | `GET /auth/list-sessions` | B | signed-in official | no | 200; session official; service identity | the caller's live sessions (Better Auth's `list-sessions`): handle, `current`, method, device summary (kind, browser, system), signed in, last used, ends; the current one first |
| `revokeSession({ token })` | `POST /auth/revoke-session` | - | signed-in official | yes | 200; session official; body `token`; `X-Oversight-Request`, `Idempotency-Key`; service identity | ends one of the caller's own sessions by its handle (`token`; Better Auth's `revoke-session`); its next call is `401` reason `session_revoked`, ending the current one is a sign-out; another person's, an ended and an unknown handle are all `404` with the same message; recorded as `session.revoked` |
| `getLiveStatus()` | `GET /oversight/live/status` | A | session | no | 200; session official | per surface the official may open (`rail_counts`, `alerts`, `requests`, `approvals`, `cases`, `evidence`, `calls`, `wall`): `asOf`, `staleAfterSeconds`, `connection` (`live`, `delayed`, `offline`), the server's `serverNow` and `retryAfterSeconds`. Section 10.8. Does not move the idle lifetime |
| `listChanges({ sinceCursor?, limit? })` | `GET /oversight/live/changes` | A | session | no | 200; session official; query `sinceCursor`, `limit` | a small typed feed (`alert.created`, `approval.requested`, `request.updated`, `case.updated`, `count.changed`), each with the domain roots it makes stale (`refresh`) and never a record; cut to the caller's sections. `cursor` to send back, `hasMore`, `reset`, `retryAfterSeconds`. Section 10.8; a server-sent stream can later use the same shapes |
| `syncPull({ sinceCursor?, limit? })` | `GET /oversight/mobile/sync` | B | session (visits and packs for `can.conductInspections`) | no | 200; session official; query `sinceCursor`, `limit` | the phone's delta of the records it keeps without a signal: the caller's visits (`InspectionRow` and today's `RouteStop`), the packs of today's visits whose checklist the caller may open, and the approvals waiting for the caller's decision, each with a `version`; `removals` for records gone, closed, reassigned or decided; `cursor`, `hasMore`, `reset` (a cursor the server does not hold for this caller answers everything), `serverNow`, `retryAfterSeconds`. The same records `getInspectorHome`, `getVisitPack` and `listApprovals` (scope `mine`) answer, never another; no record holds a child. `invalid_argument` for a `limit` outside 1 to 200 or a `sinceCursor` that is not a cursor |
| `registerPushDevice({ platform, token, appVersion, locale })` | `POST /oversight/mobile/push-devices` | B | signed-in official | yes | 200; session official; body `platform`, `token`, `appVersion`, `locale`; `X-Oversight-Request`, `Idempotency-Key` | registers this install for pushes (each launch again); the same token answers the same `deviceId` with `registeredAt` kept, a token another official registered moves to the caller. The token travels in the body only and no answer, log or audit line carries it; a push carries the change feed's shape (a kind and the reads it makes stale), never a record or a name. `invalid_argument` (`platform`, `token`, `appVersion`, `locale`) |
| `unregisterPushDevice({ deviceId })` | `DELETE /oversight/mobile/push-devices/:deviceId` | - | signed-in official | yes | 204; session official; `X-Oversight-Request`, `Idempotency-Key` | stops pushes to this install (the app calls it before it signs out). `404` for a device that is not the caller's; a replay answers nothing again |
| `beginSignIn({ method, provider?, email?, recover?, invitation?, returnTo? })` | `POST /oversight/sign-in` | - | public | no, no `Idempotency-Key` | 200; session none; body `method`, `provider`, `email`, `recover`, `invitation`, `returnTo`; `X-Oversight-Request`; service identity; provider side (not mapped by the HTTP adapter) | **Provider-side** (the sign-in conversation lives on `auth.`; the HTTP adapter offers `buildSignInRedirect` instead). **Write:** no, no `Idempotency-Key` (its `state` is the handle). `method` is `sso` or `passkey` (never a password); `recover` with an address sends a code that enrols a new passkey (7.8.2); answers an `AuthStep`. Rate limited |
| `completeSignIn({ state, code?, error? })` | `POST /oversight/sign-in/complete` | - | public | no, no `Idempotency-Key` | 200; session none; body `state`, `code`, `error`; `X-Oversight-Request`; service identity; provider side (not mapped by the HTTP adapter) | **Provider-side.** **Write:** no (state-bound). the provider's return (`?state=&code=` or `?state=&error=`) or the typed e-mailed code, which only enrols or recovers a passkey (`passkey_enrolled`, never a session); answers an `AuthStep`; sets the session cookie on `signed_in`. A reload of the callback answers the first outcome while the session stands. Rate limited |
| `beginPasskeyAuthentication({ email? })` | `POST /oversight/sign-in/passkey` | - | public | no, no `Idempotency-Key` | 200; session none; body `email`; `X-Oversight-Request`; service identity; provider side (not mapped by the HTTP adapter) | answers a `passkey` step with WebAuthn request options (an unknown address answers the same, with no credential named), or `locked` / `unknown_host` |
| `finishPasskeyAuthentication({ state, credential })` | `POST /oversight/sign-in/passkey/complete` | - | public | no, no `Idempotency-Key` | 200; session none; body `state`, `credential`; `X-Oversight-Request`; service identity; provider side (not mapped by the HTTP adapter) | **Write:** no (state-bound). `signed_in` (the session counts a second factor), `passkey_failed`, `locked` or `session_expired`. Rate limited |
| `submitSecondFactor({ state, code })` | `POST /oversight/sign-in/second-factor` | - | public | no, no `Idempotency-Key` | 200; session none; body `state`, `code`; `X-Oversight-Request`; service identity; provider side (not mapped by the HTTP adapter) | **Write:** no (state-bound). `signed_in`, `second_factor_required` with `attemptsLeft` and `wrong: true`, or `locked` on the 5th wrong code; `failed_precondition` (400) reason `state_expired` for a state that is unknown or ran out |
| `getInvitation({ token })` | `POST /public/authority/invitations/lookup` | A | public | no, no `Idempotency-Key` | 200; session none; body `token`; `X-Oversight-Request`; service identity | the authority, the role, the **domain** of the invited address and when it ends, with the state `open`, `expired`, `used` or `unknown` (a token nobody made is a state, never a 404); names nobody |
| `acceptInvitation({ token })` | `POST /authority/invitations/accept` | - | public | yes | 200; session none; body `token`; `X-Oversight-Request`, `Idempotency-Key`; service identity | needs the invited person's account on the sign-in host, not an authority session; idempotent; answers the first `AuthStep` of signing in with it (`redirect`, `code`), or `invitation_expired` / `invitation_used` |
| `requestNewInvitation({ token })` | `POST /oversight/invitations/request-new` | - | public | yes | 200; session none; body `token`; `X-Oversight-Request`, `Idempotency-Key`; service identity; provider side (not mapped by the HTTP adapter) | asks the inviter for a new link to an expired invitation; answers when; `failed_precondition` (400) reasons `invitation_open`, `invitation_used`, `already_requested` |
| `beginPasskeyRegistration()` | `POST /oversight/me/passkeys/begin` | - | signed-in official | no, no `Idempotency-Key`, step-up `security_setting` | 200; session official; `X-Oversight-Request`; service identity; provider side (not mapped by the HTTP adapter) | WebAuthn creation options and a `state`; asks for a step-up (`security_setting`) |
| `finishPasskeyRegistration({ state, credential, name? })` | `POST /oversight/me/passkeys` | - | signed-in official | yes | 201; session official; body `state`, `credential`, `name`; `X-Oversight-Request`, `Idempotency-Key`; service identity; provider side (not mapped by the HTTP adapter) | saves the passkey (`name` 1 to 40 characters); one audit line; reasons `state_expired`, `passkey_exists`, `passkey_limit` (10) |
| `listMyPasskeys()` | `GET /oversight/me/passkeys` | B | signed-in official | no | 200; session official; service identity; provider side (not mapped by the HTTP adapter) | id, name, created, last used; never the public key |
| `removePasskey({ passkeyId })` | `DELETE /oversight/me/passkeys/:passkeyId` | - | signed-in official | yes, step-up `security_setting` | 200; session official; `X-Oversight-Request`, `Idempotency-Key`; service identity; provider side (not mapped by the HTTP adapter) | `404` for anyone else's; asks for a step-up (`security_setting`); removing the last one is an audit line |
| `beginStepUp({ purpose })` | `POST /oversight/session/step-up` | - | signed-in official | no, no `Idempotency-Key` | 200; session official; body `purpose`; `X-Oversight-Request`; service identity; provider side (not mapped by the HTTP adapter) | **Provider-side.** what a step-up asks for: a second-factor code, its length and the attempts left (the server has no begin: `completeStepUp` is the one call) |
| `beginSsoStepUp({ returnHost, returnPath })` | `POST /identity/me/step-up/sso` | - | signed-in official | no, no `Idempotency-Key` | 200; session official; body `returnHost`, `returnPath`; `X-Oversight-Request`; service identity | **Write:** no (a new provider round trip each time). The single sign-on confirmation before a record that names a person (board AuthRealmStates F): `{ startUrl, provider }`, the authority's provider page and the connection's label. The provider comes back to `returnPath` on `returnHost` (a host of this authority, else `invalid_argument`) with `#sso_step_up=confirmed` or `failed`; only the session that asked is stamped, and only when the provider names the person who asked. A named record answers `permission_denied`, reason `sso_reauth_required` (details `purpose`, `provider`), without a confirmation in the last ten minutes |
| `completeStepUp({ code })` | `POST /identity/me/step-up` | - | signed-in official | no, no `Idempotency-Key` | 200; session official; body `code`; `X-Oversight-Request`; service identity | **Write:** no (the code is the proof; the platform's endpoint wants an `Idempotency-Key` header, which the adapter sends as a fresh one per attempt on a real server). the second-factor code (`POST /identity/me/step-up { code }`, the platform answers `{ confirmedAt }`): `elevated` with `stepUpUntil`, `wrong_code` with `attemptsLeft`, `locked` or `failed`; wrong codes share the second factor's counter. A passkey is a way in, never a step-up |
<!-- gen:routes:end -->

Officials sign in with the authority's own single sign-on (SAML or OIDC) or a passkey, with a second factor
unless the provider proved one, on the authority's own host and its own host-only session; never the academy
console's session, never a password (7.8). The calls of this domain that belong to the sign-in session are
marked by their `service` (`identity` or `tenancy`) in the Wire column; the sign-in conversation is the
identity provider's (`provider side`).

The demo extension (`api.demo`: list sample authorities and officials, sign in as one, switch
authority, reset) exists only on the fixture adapter. It is not part of this contract and must
never exist on the server.

States of an authority the session and the sign-in context carry (design canvas, version 11):

- `session.setup` is `{ done, of, firstFiguresAt }` while the authority's set-up is not finished
  (its first days), else `null`. While it is set, no figure about children exists: the rail's open
  counts are 0, the overview is asked through the SETUP domain, `listInspections` holds only what
  was planned since and `getRiskList` is empty.
- `authority.brand.published` is `false` until the authority publishes its brand. The colour and
  heading face are then a draft: the app applies none of it and officials, academies and the
  public see the Academorix look. It is on every answer that carries the authority (the sign-in
  context, the session, the register's and the portal's context).

The demo extension also holds `getDemoShows()` and `setDemoShow({ show, on })`: four states of
the sample world the demo menu can switch on (`firstRun`, `safeguardingWithoutTriage`,
`registerBeforeFirstCycle`, `brandNotPublished`; later `betaGate` and `connectionLost`), kept until
the demo is reset. `connectionLost` answers the wall as `connection: "stale"` with `asOf.at` at the
last tick before the loss (16:35 in the sample day), the figures unchanged: the wall and the states
board's offline strip. On the server each is a fact of the authority's configuration, never a
switch a client can set.

Going live: the real session and the real data arrive together.
A fixture domain answers for the fixture's own sample official, so it cannot sit behind a real
session; `composeOversightApi` refuses `session=http` unless every other domain is `http` too.
Until then each other domain can move to the real API by itself, with the session on the fixture,
which is how a domain is tried out as its endpoint ships.

### OVERVIEW (`VITE_OVERSIGHT_DATA_OVERVIEW`)

<!-- gen:routes:start overview -->
| Method | Route | Level | Who | Write | Wire | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| `getDayBrief()` | `GET /oversight/mobile/day-brief` | A, B | signed-in official | no | 200; session official | the caller's day in one read: their own visits (`total`, `closed`, the `next` not closed; `null` for an official who does not carry out visits), the approvals waiting for their decision and the soonest expiry, the open queues they may see (`null` where they may not), and `lines` (the kinds with something in them, urgent first: a serious alert, an approval expiring today). Counts of the caller's work, never of children |
| `getWall({ scope? })` | `GET /oversight/wall` | A, B, C | officials with the `wall` section | no | 200; session official; query `scope` | live counters (5-minute tick), licence counts, staff verified, sessions within ratio (`Rate`), one cluster per smallest area with its band mix, emergency markers, the top alerts, today's inspections, bands, findings, cases, safeguarding counts and times |
| `getOverview({ period?, scope? })` | `GET /oversight/overview` | A, B, C | officials with the `overview` section | no | 200; session official; query `period`, `scope` | nightly figures: KPIs, bands, licences expiring, scores by office, participation by sport, age and gender (`Count`, `Rate`), safety as numbers, inspections, cases, median trend; the Assistant's brief or `null` |
| `getNational()` | `GET /oversight/national` | C | `national` section, and a reach of the whole jurisdiction | no | 200; session official | the authority above its offices (boards CcNational, CcNationalAr): one row per office (areas covered, academies, scored, median, bands, late reports, overdue corrective actions, open cases) and the whole, what differs between offices (found by the server: where overdue actions are concentrated, the highest median, the academies not scored yet), who leads the authority and which sport federations see it across offices. Numbers about academies only, never children. `permission_denied` for a narrower reach or a role without the section; opening an office's academy list is a separate step in that office's own log |
<!-- gen:routes:end -->

Details the server must honour:

- `connection: "stale"` on the wall when the live counters could not be refreshed; `asOf.at` is then
  the time of the figures shown. The wall never shows a stale number as live.
- Late academies keep their last figures in the totals; `late` and `asOf.lateAcademies` say how
  many, counted inside the official's reach and the view only. `late.first` names one when the
  view holds a named one, else `null`.
- A safeguarding alert in the feed is `restricted` for everyone but the safeguarding role:
  `academy: null`, `canOpen: false`. Only the safeguarding role learns which academy.
- `brief` is `null` when the official may not use the Assistant or the authority has not agreed in
  writing to AI processing (off by default for authority data).
- Places on the map are area centres and academy branches, never a person's place.
- **Free text holds no person, in every field.** Every field an official or an academy writes in its
  own words (notes, grounds, reasons, questions, descriptions, names of a chain or a connection) is
  checked by the server, not only the academy note: a reference to a child, an email address, six
  digits or more in any script (Latin, Arabic-Indic, Persian) or a date of birth is refused with
  `invalid_argument`, reason `person_in_text`, on that field; nothing is kept. A file name, a
  reference the official is asked for, a recipient's address and a person's name given on purpose
  (an invitation, a declaration's signer) are not free text in this sense.

### MAP (`VITE_OVERSIGHT_DATA_MAP`)

Places and aggregates, never a person (design canvas, board CcGisRules):

- A pin is a branch or a venue an academy published. Never a home, a guardian's address, a pickup
  point or a live location.
- A heat map is drawn from cells the server aggregated and suppressed. The grid is fixed and never
  gets finer, however far the map is zoomed in. Athletes are counted where they train (the branch).
  "Children living here" is the statistics office's estimate, a public figure.
- One figures layer at a time (`metric`), so two layers cannot be laid over each other to work out
  a small number.
- Each month is suppressed by itself; a change between two months is sent only when both are shown.
- Safety layers are by area only and run behind the calendar: incidents join the map after the
  month ends and academies have signed them off; safeguarding concerns are counts per area, banded
  for everyone but the safeguarding role.
- No level D record is ever a map layer. Photos never sit on a map.

<!-- gen:routes:start map -->
| Method | Route | Level | Who | Write | Wire | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| `getMapAcademies({ scope?, sport?, reportsThrough?, band?, licenceStatus? })` | `GET /oversight/map/academies` | A, B, C | `map` section | no | 200; session official; query `scope`, `sport`, `reportsThrough`, `band`, `licenceStatus` | the register's filters (`band`, `licenceStatus` as `RegisterLicenceFilter`), so the map and the register show the same set; one cluster per smallest area, the most academies first, a tie by area id (academies, athletes as `Count`, band mix, licence states with `needsAttention` (expiring + lapsed + paused or suspended, added up by the server), alerts, inspections due, inspections overdue as a `BandedCount` (exact from the office level up, banded below it), open findings, corrective actions overdue, open cases); the same numbers by office (`MapOfficeCluster`), added up by the server, for a wide view; `notOnMap`: the academies counted in the clusters that have no branch location yet (the sum of the clusters' own `notOnMap`); `work`: the totals in view the layer list prints (open and critical findings, corrective actions overdue, inspections today and overdue, open cases, licences expiring); branch pins with the office, the score and the licence state (level B, what the drawer shows); today's inspections |
| `listMapAreaAcademies({ areaId, scope?, sport?, reportsThrough?, band?, licenceStatus?, cursor?, limit? })` | `GET /oversight/map/areas/:areaId/academies` | A, B | `map` section | no | 200; session official; query `scope`, `sport`, `reportsThrough`, `band`, `licenceStatus`, `cursor`, `limit` | `Page<MapAcademyRow>`, lowest band first; rows carry `canOpen`, `canPlanInspection`, `onMap` and, for an academy with no branch location, `canAskForLocation` and `locationAsk { on, by }` |
| `getHeatmap({ metric, showAs?, month?, sport?, scope? })` | `GET /oversight/map/heat` | C (A for `children`) | `map` section | no | 200; session official; query `metric`, `showAs`, `month`, `sport`, `scope` | cells with outline, `state` (`value`, `suppressed`, `secondary`, `noBase`), value and legend bin only when shown, and the parts behind a participation cell as `Count`; or rows by area, and the same rows by office (`offices`, worked out by the server: a rate from the office's own totals, concerns exact for an office all in view) |
| `getCoverage({ sport, minutes, scope? })` | `GET /oversight/map/coverage` | A | `map` section | no | 200; session official; query `sport`, `minutes`, `scope` | licensed venues, the outline within the drive time of each, children within and outside (estimates), the places outside ranked by children, the sport's saved licence plan (one plan per sport), `canPlan` |
| `getCoverageArea({ sport, minutes, gapIds })` | `POST /oversight/map/coverage/area` | A, C | `map` section | no, no `Idempotency-Key` | 200; session official; body `sport`, `minutes`, `gapIds`; `X-Oversight-Request` | what the chosen places hold together; athletes as `Count` |
| `getDrawnArea({ sport, minutes, polygon, scope? })` | `POST /oversight/map/coverage/drawn-area` | B | `map` section | no, no `Idempotency-Key` | 200; session official; body `sport`, `minutes`, `polygon`, `scope`; `X-Oversight-Request` | "Draw an area" (board CcCoverage): the official draws a free line round places on the coverage layer; the answer is which places outside the drive time lie inside it (`gapIds`, in the coverage's own order) and about how large the area is (`km2`, to the nearest ten). A read made on demand: nothing is kept. The line is 3 to 300 points `[longitude, latitude]`, open or closed; anything else, a straight line included, is `invalid_argument` (field `polygon`). A scope outside reach is `not_found`. The figures about the places stay `getCoverageArea`'s, suppressed there; the app chooses the places it named, so the drawn area adds up and saves to the licence plan like places ticked by hand |
| `saveLicencePlan({ sport, gapIds })` | `POST /oversight/map/coverage/plans/:sport/places` | B | `can.planLicences` | yes | 200; session official; body `gapIds`; `X-Oversight-Request`, `Idempotency-Key` | adds the places to that sport's plan (a place already in it stays once; a replay adds nothing) and answers the sport's whole plan; the authority's own plan; nothing is sent to an academy; audited. Taking a place out of a plan is not a call yet |
| `askForLocation({ academyId })` | `POST /oversight/map/academies/:academyId/location-requests` | B | `can.planLicences` | yes | 201; session official; `X-Oversight-Request`, `Idempotency-Key` | "Ask for a location" (board CcMapExplore, the area's drawer): asks an academy that has no branch location yet (it is not on the map, still in every count) to add one. An ask names an academy, an official and a day, nothing else. `not_found` outside reach, `permission_denied` without the capability; `failed_precondition`: `already_on_map`, `already_asked` (once). In the demo it is only recorded: the academy's portal does not list it |
| `getGisRules()` | `GET /oversight/map/rules` | A, B, C (rules, never data) | `map` section | no | 200; session official | the eleven layers with drawn-as, source, level A / B / C, audience, refresh and what may leave (`yes`, `no`, `aggregate_only`, `authority_only`; `visibleToYou` is the server's answer for this role), the eight aggregation steps with the authority's own floor and base (`limits`) and the grid, lags and fixed numbers, a worked example (seven cells of one area, cut by the very rule it explains: under the floor, hidden by secondary suppression, no hexagon), what is never on a map, the exchange (out formats, the official's sample WMS and WFS links with a placeholder key, a suppressed GeoJSON feature, what comes in) and the Assistant's rules on map pages |
<!-- gen:routes:end -->

`metric`: `participation` (athletes per 1,000 children, cells or areas), `children` (the estimate,
cells), `incidents` (per 1,000 athletes, areas, a month behind), `safeguarding` (concern alerts,
areas, a month behind, `BandedCount`). A hidden cell carries no value, no bin, no change and no
visible part. A gap id outside reach answers `not_found`.

The rules page (board CcGisRules, `/standards/maps`, reached from the map's layers and Settings,
Boundaries) reads `getGisRules`: the rules, never data.

Tile style URLs are not in the contract: the app keeps them in `src/lib/map-config.ts`, and the
page says where the tiles come from today from that file. Exchange itself (making a link,
revoking it, an export) is on the canvas and not in this contract yet: the page lists the formats
and shows sample links only.

### ENTITIES (`VITE_OVERSIGHT_DATA_ENTITIES`)

What a side drawer shows when an official presses a point on the map, a row, an alert or a chip.
The app keeps the open drawers in the address (`?drawer=academy:<id>,area:<id>`, up to three), so a
drawer can be shared and closed with Back.

<!-- gen:routes:start entities -->
| Method | Route | Level | Who | Write | Wire | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| `getEntity({ kind, id })` | `GET /oversight/entities/:kind/:id` | A, B, C | by kind: the section in the table below | no | 200; session official | a summary of one thing with its own can-flags and the things it relates to |
| `remindRequirement({ requirementId })` | `POST /oversight/entities/requirements/:requirementId/remind` | B | `can.planLicences` or `can.reviewEvidence`, `academies` section | yes | 200; session official; `X-Oversight-Request`, `Idempotency-Key` | reminds the academy of a requirement that is its to do, once a day for each. Recorded in the state, audited; nothing is sent in the demo. `failed_precondition` `not_open` (the requirement needs nothing from the academy) or `already_reminded`; `not_found` outside reach |
<!-- gen:routes:end -->

Kinds today: `academy` (licence, band, score and the seven pillars, staff verified, open findings,
cases and requests, incidents in 12 months as a `BandedCount`, last and next inspection, branches),
`area` and `office` (figures, band mix, open work, safety counts, participation per 1,000 children,
its academies), `alert`, `inspection` (every visit of the calendar, with its number, checklist and
whether the academy is told), `case` (where it stands, its last three entries, the steps the ladder
allows next, `can.issueStep`), `request` (a named record request: where it stands and its
can-flags; the record itself is never in a drawer), `requirement` (board CcEntityDrawersP1: one
standard of the pack in force for one academy, and for one branch where the standard is asked per
branch). A requirement's id is `<academy id>~<standard key>`, with `~<branch id>` after it for a
branch; the academy page (`requirements.open[].id`) and the standard page
(`meeting.notMetAcademies[].requirementId`) send it, and the app opens
`?drawer=requirement:<id>`. It answers the status (the academy page's own), `asked` and `due`
while it is the academy's to do (`corrective.becomesOn` is that date: still open, it becomes a
minor finding with a corrective action), the standard with its source, renewal and verifiers, the
points it costs its pillar now (`effect`, `null` before the academy is scored), the scorecard's
measure as `evidence` (adults, teams or branches, never children), and for the four standards
that rest on an adult's credential the adults it waits on (staff of the academy with a picture
the server chose, the credential's status and only the last four characters of a reference).
Kinds to come with their domains: `finding`, `incident` (counts only, never a child).

Who may open a kind. The server checks the section first, then reach, then the kind's own rules:

| Kind | Section the role needs | In reach when |
| --- | --- | --- |
| `academy` | `academies` | the academy's MAIN area is in the caller's reach |
| `area`, `office` | `map` or `overview` (either is enough) | every smallest area it covers is in the caller's reach |
| `alert` | `alerts` | the area of its academy (its main area), or of the alert itself, is in reach |
| `inspection` | `inspections` | the academy's main area, or the area of the branch visited, is in reach |
| `case` | `cases` | the case's area is in reach (as `listCases`) |
| `request` | `requests` | the academy is in reach (as `listRequests`) |
| `requirement` | `academies` | the academy's main area is in reach (the same rule as `academy`) |

- **Without the section, or outside reach, the answer is `not_found`, never `permission_denied`**,
  with exactly the same message as an id that does not exist: a drawer address can be shared, so
  the existence of a thing must not leak. A kind the server does not know answers the same. So an
  official with the academies and alerts sections only gets `not_found` for every office, area,
  inspection, case and request.
- **One rule for an academy in reach: its main area.** An official who reaches only the area of
  one of its branches sees that branch where branches are listed (the map, a visit to it), and
  gets `not_found` for the academy entity. Clusters and inspections place an academy the same way.
- On top of the table: a safeguarding alert is `not_found` for everyone but the safeguarding role,
  and an unannounced `inspection` still to come is `not_found` for anyone without
  `can.planInspections`.
- **`related` and every `open.*` count hold only what this caller may open.** The server runs the
  very check `getEntity` makes on each related reference and leaves out what would answer
  `not_found`: an academy relates to its area and office only for a role with the map or the
  overview, to its alerts only with the alerts section, to its visits only with the inspections
  section, to its cases only with the cases section. `open.alerts`, `open.cases` and
  `open.requests` count the same things (0 without the section); `open.findings` is a figure of
  the academy, not a list of things to open. `lastInspection.id` is absent when the caller could
  not open that visit; its date and findings stay.
- No entity carries a child's name. An academy's safety figures are banded.

### ACADEMIES (`VITE_OVERSIGHT_DATA_ACADEMIES`)

The register, one academy's page, its scorecard and its people. An academy is inside reach when
its main branch or any of its branches is in an area the official sees; outside it every call
answers `not_found`, the same as an unknown id. Athletes are a `Count`, never a list.

<!-- gen:routes:start academies -->
| Method | Route | Level | Who | Write | Wire | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| `listAcademies({ sort?, order?, q?, scope?, sport?, band?, licenceStatus?, reportsThrough?, bounds?, plannable?, cursor?, limit? })` | `GET /oversight/academies` | A, B, C | `academies` section | no | 200; session official; query `sort`, `order`, `q`, `scope`, `sport`, `band`, `licenceStatus`, `reportsThrough`, `bounds`, `plannable`, `cursor`, `limit` | `Page<RegisterRow>`, lowest band first, then lowest score. A row: academy, initials, area, office, sports, athletes (`Count` or `null`), licence `{ number, status, validTo?, date? }`, band, score, `gateFailed`, last inspection `{ date, findings }` or `null`, open findings (and by severity), corrective actions overdue, `reportsThrough`, `approvalPending` (an approval waits on one of its cases: only said to a role that opens cases and may see that approval, never for a named record request), `selfDeclared` (and how many items), `figuresFrom?`, `canOpen`, `canPlanInspection`. `total` counts every academy the filters keep. `licenceStatus` is one status or a group: `any_licensed` (licensed, with conditions or expiring), `paused_or_suspended`. `sort` is `band` (the default), `name`, `licenceExpiry` or `lastInspection`, with `order` `asc` (the default) or `desc`; a row without the value comes last; anything else answers `invalid_argument`. `bounds` is west, south, east, north in degrees (four `bounds` query values, in that order): only academies with a branch inside the box, which is the map's "In view" list (an academy with no place on the map is not in it, and `total` counts the academies in the box); a box that is not four ordered numbers answers `invalid_argument` on `bounds`. `plannable` `true` keeps the academies the caller may plan an inspection for (the sheet's choice; `total` counts them). The list is never ordered by a number about children: an order would give away a suppressed count |
| `getRegisterSummary({ scope? })` | `GET /oversight/academies/summary` | A | `academies` section | no | 200; session official; query `scope` | the figures of the register's head (total, licensed and with conditions, expiring within 30 days, below standard and by a gate, paused or suspended, lapsed, applicants, academies per reporting route), and the same as `figures[]`, each with the `filter` to pass to `listAcademies`; `canAdd` says whether the caller may add an academy |
| `getAcademy({ academyId })` | `GET /oversight/academies/:academyId` | A, B, C | `academies` section | no | 200; session official | identity and areas; licence with conditions, a measure in force, who issued it and the history of renewals; requirements (approved, needs the academy, in review, not yet; the open ones with their standard); staff summary and the staff whose credential needs something; branches with premises approval, athletes (`Count`), last and next visit; six months of scores; pillars; last and next inspection; tab counts; a timeline of system events; `can { planInspection, requestRecords, openCase, addNote }`; `addedHere` for an academy added in the demo |
| `getAddAcademyOptions()` | `GET /oversight/academies/add-options` | A | `can.planLicences` | no | 200; session official; deprecated | **Deprecated: read `getRegistrationOptions`.** What the "Add an academy" sheet needed: the smallest areas in reach with their offices, the sports, the reporting routes, the length of a name (3 to 80) and the application number the next academy takes |
| `addAcademy({ name, areaId, sports, reportsThrough })` | `POST /oversight/academies` | A | `can.planLicences` | yes | 201; session official; body `name`, `areaId`, `sports`, `reportsThrough`; `X-Oversight-Request`, `Idempotency-Key` | adds an academy as an applicant: licence pending under an application number, no score, no athletes, no branch on the map. Answers `{ row: RegisterRow, applicationNumber }`. `invalid_argument` with field details (`name`, `areaId`, `sports`, `reportsThrough`); `failed_precondition` `academy_exists` (the register has an academy of this name, in any case). Audited (a `decision` line with the application number, never the name). The demo keeps it in `FixtureState.addedAcademies`; it is counted in the register's head (`total`, `applicants`, `reportsThrough`) and has a page (`addedHere`) and a drawer, but its scorecard, people, facilities and shared records answer `not_found`, and the figures of the overview, the map and the national view stay the sample world's (an approved application now counts: section 10.5). the demo menu reset clears it. **Deprecated** (section 10.5): it is `startRegistration` with the contact role `other`, still answering the register row; it makes the application too |
| `getRegistrationOptions()` | `GET /oversight/academies/registration-options` | A | `can.planLicences` | no | 200; session official | what the "Start a registration" sheet needs: the smallest areas in reach with their offices, the sports an academy can be registered for, how an academy can report its figures (`routes`) and the length of a name (3 to 80). `permission_denied` without `can.planLicences`. Replaces `getAddAcademyOptions` |
| `startRegistration({ academyName, sports, areaId, contactRole, reportsThrough? })` | `POST /oversight/applications` | A | `can.planLicences` | yes | 201; session official; body `academyName`, `sports`, `areaId`, `contactRole`, `reportsThrough`; `X-Oversight-Request`, `Idempotency-Key` | the intake (section 10.5): an `Application` with a reference (`APP-2026-0208`), status `received`, a timeline, and the academy listed on the register as an applicant. `reportsThrough` (one of the options' `routes`) is how the academy will send its figures, `portal` when absent. `invalid_argument` (`academyName`, `sports`, `areaId`, `contactRole`, `reportsThrough`, `person_in_text`); `failed_precondition` `academy_exists`. Audited (`started_registration`) |
| `listApplications({ status?, q?, cursor?, limit? })` | `GET /oversight/applications` | A | `academies` section | no | 200; session official; query `status`, `q`, `cursor`, `limit` | applications inside reach, newest first, a cursor page of `ApplicationRow` |
| `getApplication({ applicationId })` | `GET /oversight/applications/:applicationId` | A | `academies` section | no | 200; session official | the application with its timeline (`received`, `review_started`, `information_requested`, `information_received`, `approved`, `declined`), `revision`, the licence number and academy once approved, `can` |
| `decideApplication({ applicationId, decision, reason, revision? })` | `POST /oversight/applications/:applicationId/decision` | A | `can.planLicences`, step-up `approval` | yes, step-up `approval` | 200; session official; body `decision`, `reason`, `revision`; `X-Oversight-Request`, `Idempotency-Key`, `If-Match` | `approve` licenses the academy (it joins the register, overview, map and national figures); `decline` takes it off the list. `reason` 20 to 500 characters. `failed_precondition` `already_decided`, `waiting_for_information` (approve only); `aborted` `stale_revision`; `reauth_required`. Audited (`approved_application`, `declined_application`) |
| `requestMoreInformation({ applicationId, message, revision? })` | `POST /oversight/applications/:applicationId/information-requests` | A | `can.planLicences` | yes | 200; session official; body `message`, `revision`; `X-Oversight-Request`, `Idempotency-Key`, `If-Match` | status `needs_information`; the server's clock brings the reply (section 10.5). `failed_precondition` `already_decided`, `waiting_for_information`. Audited (`asked_application_information`) |
| `getAcademyInspections({ academyId })` | `GET /oversight/academies/:academyId/inspections` | B | `academies` section | no | 200; session official | the page's Inspections tab: the academy's visits newest first (the calendar's `InspectionRow`: number, kind, branch, inspector, status, findings by severity, `noticeToAcademy`, `problem?`) as far as the caller may know of them (an unannounced visit still to come is left out for an official who cannot plan it), as many as `counts.inspections`; `canPlan`. An academy added in the demo and an applicant answer what they have; outside reach `not_found` |
| `addAcademyNote({ academyId, note })` | `POST /oversight/academies/:academyId/notes` | B | `academies` section | yes | 201; session official; body `note`; `X-Oversight-Request`, `Idempotency-Key` | adds a note for the authority's officials to the academy's activity (`kind` `official_note`, with `note` and `by`); the academy never sees it. `note` 3 to 500 characters; `invalid_argument` (field `note`) also for text the server recognises as a person: a reference to a child (`ATH-`), an email address, six digits or more, a date of birth. A name cannot be recognised: the field's hint and the official's duty stay. Audited (a `decision` line with the licence number, never the text). `not_found` outside reach. Kept in `FixtureState.academyNotes`; cleared by the demo menu reset |
| `getScorecard({ academyId })` | `GET /oversight/academies/:academyId/scorecard` | B, C | `academies` section | no | 200; session official | score, band, the pack in force, score by month with the month a pack came into force, the move since last month; seven pillars with points and weight; per pillar its standards and a "why this number" block. A provisional academy answers `provisional { daysOfData, scoreOn, linkedOn, pillars[] }` and `pillars: null`. A failed gate answers `failedGate` and its pillar first |
| `getCompare({ academyIds })` | `GET /oversight/academies/compare` | C | `academies` section | no | 200; session official; query `academyIds` | 1 to 4 academies in the order asked, each once (`invalid_argument` for none or more); per academy the band and score, its seven pillars as points of weight (`pillars` is `null` until scored), the licence with its conditions, staff fully verified with a `Rate` (`tooFew` under the authority's base), sessions within ratio as a `Rate` on a count of sessions with whether an alert is open, incidents signed off in time as a `Rate`, open findings and overdue corrective actions, the last and next visit (an unannounced visit still to come only for those who plan visits), family feedback answers against the 20 needed; a pillar with too few family answers is not scored and `spread` says how the other pillars' points make the score; `sportStandards` for the sports that have their own (pool checks, apparatus checks) with met, not met or not applicable per academy. `not_found` for any academy outside reach, with the same message as an unknown id |
| `getScoreGuide({ academyId? })` | `GET /oversight/academies/score-guide` | C | `academies` section | no | 200; session official; query `academyId` | how the scorecard works (boards CcScoreMap, P1, P2) on one academy's numbers (default: the first scored academy in reach): the pack (version, date, 28 standards, 6 gates), the seven pillars with weight, standards, gates and the academy's points (`null` when not scored), the six gate standards and an academy whose band is set by a failed gate, the four bands with their academies in reach, the computation worked step by step, six months of snapshots with the pack change marked, what is verified and self-declared, when the academy, the authority and the public see the score, and two hard cases. `not_found` for an academy outside reach |
| `searchAcademies({ q, limit? })` | `GET /oversight/academies/search` | A, B | `academies` section | no | 200; session official; query `q`, `limit` | the top bar's "Find an academy or licence" (board CcRail, Command K): academies by name (any language), place or licence number (dashes and case ignored), inside reach, best first (licence number, names that start with the words, then the rest), with the field that matched. 1 to 80 characters, `limit` 1 to 20 (default 8). Academies only: no child, guardian or staff member is searched, so none can be in a result. `invalid_argument` for an empty or long search; `permission_denied` for a role without the section |
| `listAcademyStaff({ academyId })` | `GET /oversight/academies/:academyId/staff` | B (adults only) | `academies` section | no | 200; session official | the staff the academy named for the coach register: name, role, branch, four credentials each with status, date and the last four characters of a reference, coach register status; a summary (total, fully verified, expiring, not verified, coaches, on the register, in grace, share verified as a `Rate`) |
<!-- gen:routes:end -->

Details the server must honour:

- **The scorecard adds up.** Standards' points add up to their pillar's, pillars' to the score,
  pillar weights to 100 (tested). A failed gate standard has 0 points and sets the lowest band
  whatever the score; `failedGate.ifResolved` says what the score and band would be without it.
- **A standard** carries `key` (`<pillar>.<standard>`, also the catalogue key of its title),
  `value`, `source` (`system`, `document`, `inspection`, `survey`, `declaration`, `registry`),
  `verifiedOn`, `selfDeclared`, `gate`, `gateFailed`, `points`, `weight` and, under full points,
  `whatWouldRaise { textKey, points, params? }`. `value` is `of` (met of how many adults, teams,
  branches, reports or answers: never children), `rate` (a `Rate` about sessions or incidents,
  `tooFew` under the rate base), `status`, or `per100`.
- **Safeguarding on a scorecard is counts and times only.** The concerns behind "triaged on time"
  are a `SafetyCount`: a band for everyone, the exact count for the safeguarding role; the rate is
  `tooFew` at one academy. `why.askOfficial` names the official who may see more.
- **Staff are adults named for the coach register** (level B). A credential is a status, dates and
  `maskedReference` (four characters); the result of a background check never leaves the academy.
  `verifiedShare` is `tooFew` under the rate base (adults, so no floor).
- **Words are keys.** Where a row says something in a sentence (a condition, a note, a reason, what
  would raise a standard) it sends a `TextRef { key, params? }`, never wording. Every key a server
  may send is in `OVERSIGHT_TEXT_KEYS` (`contracts/text-keys.ts`), by the field that carries it; the
  contract suite refuses a key that is not listed.
- A role without the cases section learns no case from an academy: `counts.cases` is `null` and a
  measure carries no `caseId`.

### INSPECTIONS (`VITE_OVERSIGHT_DATA_INSPECTIONS`)

A visit is at a branch an academy published, and belongs to that branch's area and office.

<!-- gen:routes:start inspections -->
| Method | Route | Level | Who | Write | Wire | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| `listInspections({ from, to, scope?, inspectorId?, kind?, visitKind? })` | `GET /oversight/inspections` | A, B | `inspections` section | no | 200; session official; query `from`, `to`, `scope`, `inspectorId`, `kind`, `visitKind` | the visits of a period, oldest first: id, number, academy, branch, office, kind, `visitKind` (one of the nine) and `packVersion` (the version of the kind's checklist pack the visit takes), date, time, inspector, status, findings by severity, `noticeToAcademy`, who planned it, a `problem` to sort out; `summary { total, done, today, unannounced }` over the period and scope (before the inspector and kind filters; `visitKind` narrows to one of the nine kinds); `problems[]` (a clash, an inspector on leave, a branch closed that day); each inspector's load and leave; `canPlan` |
| `getInspectionPlanOptions({ academyId })` | `GET /oversight/academies/:academyId/inspection-options` | A, B | `can.planInspections` | no | 200; session official | the academy's standing (band, score, licence status, a measure in force with its case, an appeal decision date, why it is on the risk list), its branches (last inspected, a visit already planned, closure days), the kinds of visit with the notice each gives, the inspectors who cover it with their visits from today on, their leave, how many of the academy's last visits each made in a row and a declared conflict, `rotation` (the most visits in a row and whether one more is refused or only warned), open findings a follow-up would re-check, the checklist of the pack in force (items, answered by evidence on file, to see on site), the length of a visit |
| `planInspection({ academyId, branchId, kind?, visitKind?, modules?, notice?, date, time, inspectorId, revision? })` | `POST /oversight/inspections` | B | `can.planInspections` | yes | 201; session official; body `academyId`, `branchId`, `kind`, `visitKind`, `modules`, `notice`, `date`, `time`, `inspectorId`, `revision`; `X-Oversight-Request`, `Idempotency-Key`, `If-Match` | answers the new visit, `noticeToAcademy`, `academyToldOn?`, `measureInForce`, `addedToCaseId?`, `branchClosed`. Audited. `visitKind` (one of the nine kinds, section 12) picks the checklist: the pack is proposed from the academy's facts and pinned, at the version in force on `date`, with the supervisor's `modules` changes (each with a reason); `notice` says whether the academy is told, for a kind whose rule is `either` (`invalid_argument` at `notice` for any other); `kind` is the older vocabulary (one of the two is needed, `visitKind` wins). The answer carries `pack`, `proposedPack`, `changedModules` and `warnings`. `failed_precondition` `conflict_of_interest` |
| `getRiskList({ scope? })` | `GET /oversight/inspections/due` | B | `inspections` section | no | 200; session official; query `scope` | "due by risk": academies in reach, the riskiest first, each with its level, reasons (`TextRef`), last inspected, the next visit the caller may know of, `canPlan` |
<!-- gen:routes:end -->

Details the server must honour:

- **An unannounced visit is not told to the academy** (`noticeToAcademy: false`), and until the
  day it is known only to officials with `can.planInspections`: for everyone else it is in no
  list, no academy page, no `related`, and its drawer is `not_found`. It is still counted.
- `planInspection` answers, in this order: `permission_denied` without the capability;
  `not_found` for an academy outside reach; `invalid_argument` (field details) for a branch of
  another academy, an unknown kind, a date or time in the past, an inspector who does not cover the
  branch; `failed_precondition` with reason `no_licence_yet` (an applicant is visited through its
  application), `inspector_on_leave` or `inspector_busy` (another visit of theirs within the
  length of a visit).
- Planning for an academy with a measure in force is allowed and flagged; the visit is added to
  the measure's case. A closure day does not refuse: the answer says `branchClosed`.
- A planned visit shows at once in the calendar, the overview's and the map's counts for its
  month, the academy's page and drawer as the next visit, and the risk list.
- The tablet copy of a checklist holds facilities, staff statuses and documents. Nothing about
  children.

#### In the field: routes, the checklist, findings, corrective actions

Boards CcInspectionRoute, CcTabletChecklist, CcTabletFinding, CcInspectorPhone, CcInspectorApp and
CcCorrective. Contract `src/contracts/field.ts` (`FieldApi`), same switch as INSPECTIONS.

<!-- gen:routes:start inspections-field -->
| Method | Route | Level | Who | Write | Wire | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| `getInspectionRoute({ date, scope?, inspectorId? })` | `GET /oversight/inspections/routes` | A, B | `inspections` section | no | 200; session official; query `date`, `scope`, `inspectorId` | a day's visits as each inspector's route: stops in the order of the day (the visit row, started / ended, checklist `{ items, fromRecords }`, `placeApproximate` when the academy sent an address and no pin: the stop is then the area's centre, `moved`, `legBefore { minutes, via, from?, to? }`, `lock { state, presenceLock, amended? }`: not today, locked until the place is confirmed, ready, started, paused, closed or reassigned, and how many amendments after the close), `sentToPhoneAt?`, `canSendToPhone`; `travelAsOf` for today, `null` otherwise. Stops are branches, never homes. An unannounced visit still to come follows the calendar's rule |
| `sendRouteToPhone({ date, inspectorId })` | `POST /oversight/inspections/routes/send` | B | `can.planInspections` | yes | 200; session official; body `date`, `inspectorId`; `X-Oversight-Request`, `Idempotency-Key` | `not_found` for an inspector with no visit in reach that day. Audited |
| `getInspectorHome()` | `GET /oversight/inspector/home` | B | `can.conductInspections` | no | 200; session official | the caller's own day: today's stops, the next visits, what was sent today, the findings recorded today |
| `getInspectorDeviceKey()` | `GET /oversight/inspector/device/key` | B | `can.conductInspections` | no | 200; session official | the key the caller's device seals its outbox with (AES-256-GCM, 32 bytes base64url): the caller's own only, one per official, `keyId` stable until the server rotates it (every 30 days), `expiresAt` when the device asks again (12 hours at most), `previous` the key the last rotation retired for 14 days after it (the device re-seals what it holds under it, then drops it) or `null`. Drawn at random and kept sealed by services/oversight; `Cache-Control: no-store`; never logged, traced or audited by value; the device holds it in memory only and drops it at sign-out |
| `reportDeviceEvent({ event, clientEventId, actorId, stepUpId, count, officialIds, deletionDay })` | `POST /oversight/inspector/device/events` | B | `can.conductInspections` | yes | 200; session official; body `event`, `clientEventId`, `actorId`, `stepUpId`, `count`, `officialIds`, `deletionDay`; `X-Oversight-Request`, `Idempotency-Key` | an audit event the caller's device queued while offline (ACA-862): `inspection.foreign_unsent.discarded`, the discard of another official's sealed items on a shared device. The allowlisted fields only (`invalid_argument` names any other): never an item, its content, a key or ciphertext. The authority is the session's; an actor other than the caller or an official outside the caller's authority is `not_found`. Idempotent on `clientEventId` (a replay answers `recorded: false` and adds no line). Audited through `@academorix/audit` (`foreign_unsent_discarded`, reference the step-up id, the other officials named on the line). The step-up id is checked against the caller's own step-up records (ACA-2620): one the server does not hold, or a deletion day outside that session, still records the line with the detail `step_up_unverified` |
| `getVisitChecklist({ inspectionId })` | `GET /oversight/inspections/:inspectionId/checklist` | B | `inspections` section, visit in reach | no | 200; session official | the visit row, the academy's standing (licence, band, score), who meets the inspector (the owner: an adult, name and phone), `state`, `startedAt`, `moved`, `academyToldOn`, the sections with their items (`textKey`, `source`, `fromRecords`, `evidence`, `ask`, `answer`, `note`, `photoList` (one object per photo: `name`, `fileId` when there is a file, `state` of its scan), `recordedBeforeEvidenceRule` on an older answer kept as it was before the evidence and reason rules, `recheck` for an open finding with the academy's reply, `findingId`), totals, the findings recorded in the visit, the severity rules, `canAnswer`, `startBlocked`, the `report` once closed. Nothing about a child: no field can hold one |
| `startVisit({ inspectionId, stampId? })` | `POST /oversight/inspections/:inspectionId/start` | B | `can.conductInspections`, the visit's own inspector | yes | 200; session official; body `stampId`; `X-Oversight-Request`, `Idempotency-Key` | records the arrival; the academy sees it at once. `failed_precondition`: `not_today`, `already_started`. With the presence lock on, a start needs the start stamp (`stampId`) with `startAllowed`: `failed_precondition` `place_not_confirmed` |
| `answerChecklistItem({ inspectionId, itemId, answer, note?, photos?, photoFileIds? })` | `PUT /oversight/inspections/:inspectionId/checklist/:itemId` | B | the visit's own inspector | yes | 200; session official; body `answer`, `note`, `photos`, `photoFileIds`; `X-Oversight-Request`, `Idempotency-Key` | `met`, `not_met`, `not_seen`, `not_applicable`. `photos` (names with no file) and `photoFileIds` (uploaded, `clean`) are the item's photos after this answer and replace its list; leave both out to keep them. A file the scan refused is `invalid_argument` (`photo_refused`) at `photoFileIds`, one still being scanned `failed_precondition` `scan_pending`. `failed_precondition`: `not_started`, `visit_closed`. An answer other than `not_met` drops the item's finding |
| `recordFinding({ inspectionId, itemId?, severity?, what, photos?, photoFileIds?, standardKey?, space?, fixedWhileThere?, academyTold?, packVersionId? })` | `POST /oversight/inspections/:inspectionId/findings` | B | the visit's own inspector | yes | 201; session official; body `itemId`, `severity`, `what`, `photos`, `photoFileIds`, `standardKey`, `space`, `fixedWhileThere`, `academyTold`, `packVersionId`; `X-Oversight-Request`, `Idempotency-Key` | one finding per item; answers the item `not_met`; `replyBy` from the pack's severity rule; the finding's `photoList` is read as the item's. A photo that may show a person is refused (`invalid_argument`, `photo_refused` for an uploaded file: the scan decides, there is no separate check call). `itemId` is optional: a finding outside the checklist names `standardKey` (or `other`); with `packVersionId` the severity defaults to the pack's and can only be raised (`severity_below_pack`) |
| `closeVisit({ inspectionId, signature?, receipt?, representative?, representativeNote?, handPhone?, integrity?, stampId? })` | `POST /oversight/inspections/:inspectionId/close` | B | the visit's own inspector | yes | 200; session official; body `signature`, `receipt`, `representative`, `representativeNote`, `handPhone`, `integrity`, `stampId`; `X-Oversight-Request`, `Idempotency-Key` | `failed_precondition` `items_unanswered`. Once the report has arrived: the visit is done with its findings by severity, it is the academy's last inspection, each finding is a corrective action waiting for a reply, and each open finding the visit found met is closed. Audited. `receipt` (`received`, `declined`, `refused`) replaces `signature`; the representative, the integrity line and the close stamp are kept; `evidence_missing` and `reason_missing` for a visit answered by type (`getVisitClosePreview`) |
| `getQuickNotes()` | `GET /oversight/inspector/notes` | B | `can.conductInspections` | no | 200; session official | board CcInspectorPhone. `targets`: the caller's own visits a note can go on (today's by time, then the next two; the one on site is marked `onSite`), `notes`: the caller's notes newest first (`text`, `photo` file name, `academy`, `savedAt`) |
| `saveQuickNote({ inspectionId, text, photo?, photoFileId? })` | `POST /oversight/inspector/notes` | B | `can.conductInspections`, one of the caller's own coming visits | yes | 201; session official; body `inspectionId`, `text`, `photo`, `photoFileId`; `X-Oversight-Request`, `Idempotency-Key` | the inspector's words (1 to 500 characters) and one photo of a place put on the visit's record. Another visit, or one outside reach, is `not_found`. A photo that may show a person is refused (`invalid_argument`, field `photo`). Offline, the app keeps the note in its own outbox on the device (the contract has no offline state) and sends it when there is signal. No field can hold a child's name; the app says so beside the field |
| `listCorrectiveActions({ scope?, severity?, inspectorId?, status?, q?, cursor?, limit? })` | `GET /oversight/corrective-actions` | B | `inspections` section | no | 200; session official; query `scope`, `severity`, `inspectorId`, `status`, `q`, `cursor`, `limit` | `summary { open, bySeverity, waiting, replied, overdue, acceptedThisMonth }` over the scope, before the other filters; rows overdue first, then replies to decide, then waiting, the most severe first, newest first; `total` counts named academies or not; open actions unless `status: "accepted"`; `canExport` |
| `getCorrectiveAction({ actionId })` | `GET /oversight/corrective-actions/:actionId` | B | `inspections` section, academy in reach | no | 200; session official | the row, where it comes from (a visit or a case step), the standard, a `headline`, `figures` (counts from the academy's records, already suppressed), the history (raised, reply with attachments `kept` or `blocked`, asked again, overdue alert, a figure, a visit planned, accepted, reopened, added to a case), `caseToAdd`, `addedToCase`, `canAddToCase` |
| `decideCorrectiveAction({ actionId, decision, message? })` | `POST /oversight/corrective-actions/:actionId/decision` | B | `can.reviewCorrectiveActions` | yes | 200; session official; body `decision`, `message`; `X-Oversight-Request`, `Idempotency-Key` | `accept` closes it with the evidence sent, `ask_again` needs a message, `reopen` takes an accepted one back. `failed_precondition` `wrong_status`. Audited |
| `addCorrectiveActionToCase({ actionId })` | `POST /oversight/corrective-actions/:actionId/case` | B | `can.issueCaseSteps` | yes | 200; session official; `X-Oversight-Request`, `Idempotency-Key` | adds the action to the academy's open case; `failed_precondition` `no_case` |
<!-- gen:routes:end -->

Details the server must honour:

- Two capabilities are new in the session: `can.conductInspections` (inspectors) and
  `can.reviewCorrectiveActions` (inspectors, the head of licensing).
- A write to a visit answers, in this order: `permission_denied` without the section;
  `not_found` for a visit outside reach or one the caller may not know of; `permission_denied`
  for anyone but the visit's own inspector; `invalid_argument`; `failed_precondition`.
- **Offline is the client's.** The server has no device state: no `offline`, no `pending`, no
  outbox, no call to switch a device off (`setInspectorDeviceOffline` is gone). The inspector app keeps
  its own outbox in IndexedDB (drafts and writes in order, each with its idempotency key, photos as
  blobs with their SHA-256) and sends it when the phone is back online; the server only ever sees
  the writes arrive, and nothing of the visit reaches the calendar, the academy's record or the
  corrective actions before then. Every write of a visit is idempotent per key, so a send repeated
  after a lost answer is done once (`Idempotency-Replayed: true`). A write for a visit that was closed,
  cancelled or reassigned meanwhile is `failed_precondition` (`visit_closed`) or `not_found`: the app
  keeps it and says "Not sent". The arrival and the close are stamped on receipt (no `capturedAt` yet:
  a gap listed in the app's hand-over).
- **The outbox is encrypted at rest (IN-7).** `getInspectorDeviceKey` gives the signed-in
  inspector the key their device seals the outbox with: 32 random bytes (AES-256-GCM, base64url),
  one per official, the caller's own only, with a `keyId` that stays the same until the server
  rotates it and an `expiresAt` after which the device asks again. The answer is
  `Cache-Control: no-store`, never logged or audited by value. The device imports it
  non-extractable and holds it in memory only (never in storage, a cache or the outbox) and drops
  it at sign-out; `@academorix/oversight-api/device-vault` seals each entry with a fresh IV and
  binds its id, key id, official and sealing time into the seal, so storage holds ciphertext and
  those four fields only. Entries another official sealed on a shared device stay sealed and are
  deleted 14 days after they were sealed (`OTHER_OFFICIAL_MAX_AGE_DAYS`); the official's own
  entries are kept until sent.
- **Another official's items on a shared phone (IN-6, the lead's yes of 19 Nov 2026).** The
  outbox tells the signed-in inspector how many sealed items of another official wait on the
  device, how many officials they belong to (never who), that only their owner can send them by
  signing in on that device, and the day the oldest is deleted (`others()`, `othersOnDevice`).
  The inspector may discard them sooner, unread and unsent, with `discardOthers(proof)`: it
  deletes every entry of another official and keeps the inspector's own, and refuses with
  `step_up_required` unless the session's own answer (`auth.authLevel` `elevated` and
  `auth.stepUpUntil` after `auth.serverNow`) shows a step-up that still counts. The step-up's
  purpose is `security_setting` (`DISCARD_OTHERS_STEP_UP`, always asked). The step-up sheet asks
  the person to press again rather than discarding behind their back.
- **The discard is audited on the server (ACA-862, the CTO's ruling of 26 Nov 2026).** A discard
  that deleted anything queues exactly one event on the device, `inspection.foreign_unsent.discarded`,
  with `DEVICE_AUDIT_EVENT_FIELDS` only: a `clientEventId` made on the device, the actor's official
  id, the step-up's id (`stepUpIdOf`: `stp_` and 32 hex digits of the session and its window's end,
  never the session's handle), the item count, the other officials' ids and the deletion day. It
  never carries an item, its content, a key or ciphertext. When the device is next online
  (`reportPendingEvents`) it sends the event with `reportDeviceEvent`; only the official who
  discarded sends it, and a failed send keeps it for the next time. The server takes the authority
  from the session, accepts the allowlisted fields only (`invalid_argument` names any other),
  answers `not_found` for an actor other than the caller or an official outside the caller's
  authority, and is idempotent on `clientEventId`: a replay answers the first receipt with
  `recorded: false` and adds no line. It records one audit line (kind `inspection`,
  `foreign_unsent_discarded`, reference the step-up id) through `@academorix/audit`.
- **Photos are of places.** A photo is kept only when the device's check finds no person in it;
  otherwise it is deleted on the device and nothing of it is sent. A reply from an academy whose
  attachment names children is `blocked`: not opened, not kept, and the academy is told to send a
  count.
- A count made on site ("2 coaches, 14 athletes") is a `TextRef` value the server suppressed:
  under the authority's floor the sentence without the number is sent.
- An overdue action raises an alert; an unannounced re-check planned for it is marked
  `hiddenFromAcademy` and is named only to officials who may know of the visit.

### CASES (`VITE_OVERSIGHT_DATA_CASES`)

Every suspected breach from the first notice to closure. A case belongs to the area of its
academy's main branch.

<!-- gen:routes:start cases -->
| Method | Route | Level | Who | Write | Wire | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| `listCases({ scope?, step?, ownerId?, academyId?, search?, cursor?, limit? })` | `GET /oversight/cases` | B | `cases` section | no | 200; session official; query `scope`, `step`, `ownerId`, `academyId`, `search`, `cursor`, `limit` | `Page<CaseRow>` in the order opened (a row's `approvalPending` says an approval waits on the case), with `summary { open, byStep, appeals, measuresInForce, measureKinds, lateAppeals, notStarted, closedThisYear }`, `canIssueSteps` and `owners` (whoever owns a case in the `scope`, before `ownerId`, `step` and `search` narrow it: the choices of the Owner filter, by name). `academyId` cuts the list to one academy's cases (an academy outside reach or unknown is an empty list). `search` matches the case number, the academy's name or its licence number (case and surrounding space ignored, inside the caller's reach and the chosen view, `total` counts what matched); it never matches a person. A row: case number (also its id), title key, academy, area, office, standard key and whether it is a gate, origin, opened, `step`, `ladderStep`, a measure, an appeal, the next deadline (`passed` when behind the clock), a note, the owner. No `step`: open cases; a ladder step: open cases standing there; `appeal` (a pending appeal, a late one waiting for the chair included); `closed` (this year). The `summary` follows `scope`, `ownerId`, `academyId` and `search` (never `step` or the page): narrowed by any of the last three, each figure counts exactly the rows its tab lists (a tile's number is the number of rows it opens); unnarrowed it is the whole view's figures, which also count cases the sample cannot name (`contract.casescounts.test.ts`) |
| `getCase({ caseId })` | `GET /oversight/cases/:caseId` | B | `cases` section | no | 200; session official | the head, every deadline, the standard and its pillar, the legal reference in the authority's own words, the timeline oldest first, what the public register shows because of the case, the steps the ladder allows next, which of them need a second approver, who may be it, `pendingApprovalId` (the approval waiting on the case, or `null`), `can { issueStep, approve }` |
| `issueCaseStep({ caseId, kind, reason, correctivePeriodDays?, secondApproverId?, fineReference?, measure?, revision? })` | `POST /oversight/cases/:caseId/steps` | B | `can.issueCaseSteps` | yes | 200; session official; body `kind`, `reason`, `correctivePeriodDays`, `secondApproverId`, `fineReference`, `measure`, `revision`; `X-Oversight-Request`, `Idempotency-Key`, `If-Match`; may answer 202 (approval) | `kind`: `notice`, `warning`, `fine_reference`, `measure`, `close`. Answers the case as it stands after the step. Audited; the academy sees the step the moment it is issued. Where an approval chain governs the step (section 9) the answer is `202` with a `PendingApprovalAnswer` (`outcome: "pending_approval"`, `approvalId`) and **nothing is applied**: the case lists the step in `pendingSteps` (state `pending_approval`) and refuses another step with `approval_pending` until it is decided |
| `getOpenCaseOptions({ academyId? })` | `GET /oversight/cases/open-options` | B | `can.issueCaseSteps` | no | 200; session official; query `academyId` | what the "Open a case" sheet needs: the academies in reach that have a licence (an applicant is left out), the standards of the pack in force (key, pillar, gate), the origins (`finding`, `alert`, `requirement`, `complaint`), with an academy the grounds its own record offers (the failed gate as a finding, each requirement that needs the academy; `hasOpenCase` marks one already a case), the owners (the caller first, then officials who issue steps and cover the academy's area), the approval chain (`secondApproverFor`, `differentPeople`) and the length of the grounds (20 to 500) |
| `openCase({ academyId, standardKey, origin, grounds, ownerId? })` | `POST /oversight/cases` | B | `can.issueCaseSteps` | yes | 201; session official; body `academyId`, `standardKey`, `origin`, `grounds`, `ownerId`; `X-Oversight-Request`, `Idempotency-Key` | opens a case with no step issued; the ladder starts from the owner's first step. Answers the case as `getCase` does (`step` `opened`, no deadline, one timeline entry with the grounds word for word). `ownerId` absent: the caller. Audited (an `enforcement` line with the case's number, never the grounds); the academy sees the case the moment it opens |
<!-- gen:routes:end -->

<!-- gen:routes:start cases-appeals -->
| Method | Route | Level | Who | Write | Wire | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| `getAppeal({ caseId })` | `GET /oversight/cases/:caseId/appeal` | B | `cases` section and reach, or a seat on the committee | no | 200; session official | the appeal's reference, status (`late_waiting`, `in_progress`, `decision_proposed`, `decided`, `declined_late`), when and by whom it was filed, the step appealed with its entry, the window (days from the profile, the day it ends, on time or days late), the academy's grounds, its documents by name, the committee and who the rule keeps out, the hearing, the day a decision is due, the chair's ruling on a late filing, the recorded decision with each member's confirmation, the fine reference that is not part of it, the register now and after the decision, `can { decideLate, recordDecision, confirm, scheduleHearing }`. `not_found` for a case with no appeal, outside reach and for a role with neither the section nor a seat |
| `getAppealEffect({ caseId, outcome, newEnd? })` | `GET /oversight/cases/:caseId/appeal/effect` | B | as `getAppeal` | no | 200; session official; query `outcome`, `newEnd` | what `uphold`, `vary` or `set_aside` would change on the public register, the day a shown measure leaves it, the latest end the committee may set, and field problems for the date (`required`, `not_future`, `not_shorter`). Asking changes nothing |
| `fileAppeal({ caseId, grounds, documents?, documentFileIds? })` | `POST /oversight/cases/:caseId/appeal` | B | `can.issueCaseSteps` | yes | 201; session official; body `grounds`, `documents`, `documentFileIds`; `X-Oversight-Request`, `Idempotency-Key` | the demo's stand-in for the academy's portal. `grounds` 20 to 1000 characters; `failed_precondition` `case_closed`, `appeal_exists`, `step_not_appealable`. A filing after `appealWindowDays` is `late_waiting`; in time it forms the committee and sets a hearing |
| `scheduleAppealHearing({ caseId, date, time, revision? })` | `POST /oversight/cases/:caseId/appeal/hearing` | B | the committee chair | yes | 200; session official; body `date`, `time`, `revision`; `X-Oversight-Request`, `Idempotency-Key`, `If-Match` | a day after today and not after the day a decision is due |
| `decideLateAppeal({ caseId, outcome, reason })` | `POST /oversight/cases/:caseId/appeal/late` | B | the committee chair | yes | 200; session official; body `outcome`, `reason`; `X-Oversight-Request`, `Idempotency-Key` | `accepted` or `declined`; `reason` 20 to 500 characters, read by the academy word for word; `failed_precondition` `not_late` |
| `proposeAppealDecision({ caseId, outcome, newEnd?, reasons })` | `POST /oversight/cases/:caseId/appeal/decision` | B | a committee member | yes | 200; session official; body `outcome`, `newEnd`, `reasons`; `X-Oversight-Request`, `Idempotency-Key` | `uphold`, `vary` (a new end before the end appealed and after today) or `set_aside`; `reasons` 20 to 700 characters. The recorder's agreement counts; `failed_precondition` `not_in_progress`, `already_recorded` |
| `confirmAppealDecision({ caseId, method })` | `POST /oversight/cases/:caseId/appeal/confirm` | B | a committee member | yes, step-up `approval` | 200; session official; body `method`; `X-Oversight-Request`, `Idempotency-Key` | `method`: `passkey` or `sign_in`. Two of three make the decision final: the case, its timeline, the counts, the public register and the academy's Activity follow at once. `failed_precondition` `nothing_to_confirm`, `already_confirmed` |
| `getEnforcementLadder()` | `GET /oversight/cases/ladder` | B | `cases` section | no | 200; session official | the ladder's ten rows with this authority's windows, maximums and who needs a second approver, the settings (appeal windows, decision days, measure maximums, the fine schedule in minor units, the steps with four eyes), a live example of a measure that went on the register before its window ended, and the case counts by step |
<!-- gen:routes:end -->

Details the server must honour:

- **An appeal** is against one step: a measure, else a warning. A fine reference is contested in
  the government's fines system and is never part of an appeal here. The committee is three
  officials, the chair first; nobody who issued, approved or inspected in the case may sit
  (`left`). Two of three agree for a decision to stand; it is final. A late filing waits for the
  chair, who accepts it or declines it with a reason the academy reads. A decision is an entry
  after the others in the case's timeline and moves the public register: a varied measure
  leaves it on its new day, a set-aside one at once. Never shortened past today and never made
  longer.
- **A case never names a child** and never holds a record about one: those are reached only
  through a named record request (level D). A document of a case is a name and a reference;
  opening it is the evidence domain's signed link.
- **The timeline is append-only.** Nothing is edited or deleted; a correction is a new entry.
  An entry: kind, time, who (an official, the academy or the system), `text` (a `TextRef`) or the
  official's own `reason`, `issuedAt` and `approvedBy` / `approvedAt` where a second official
  approved, the appeal committee's members, documents, a note, and where they apply a fine, a
  measure, a corrective date, a branch, an inspection.
- **Four eyes.** A fine reference and a measure always need a second approver; an authority may
  ask for one on warnings too (`approverNeededFor`). The approver holds `can.approveMeasures`, has
  the case inside reach, and is never the official who issues the step.
- `openCase` answers, in this order: `permission_denied` without the capability; `not_found` for an
  academy outside reach (the same message as one that does not exist); `failed_precondition` with
  reason `no_licence_yet` for an applicant; `invalid_argument` with field details (`standardKey`
  not in the pack, `origin`, `grounds` 20 to 500 characters, `ownerId` unknown); then
  `failed_precondition` with reason `owner_not_allowed` (the approval chain's rule: whoever owns a
  case proposes its steps, so the owner must hold `can.issueCaseSteps`, have the cases section and
  cover the academy's area; a second approver is then somebody else) and `case_exists` (an open case
  on the same academy and standard). Cases opened in the demo are kept in `FixtureState.openedCases`
  (numbered from 045 on, the sample world's own go to 044), counted in `summary.open` and
  `summary.notStarted` until a step is issued, and cleared by "Reset demo data".
- `issueCaseStep` answers, in this order: `permission_denied` without the capability; `not_found`
  outside reach; `invalid_argument` with field details (`reason` 20 to 500 characters;
  `correctivePeriodDays` 7, 14 or 30; `fineReference.reference`, `fineReference.amountMinor` a
  whole amount above 0; `measure.kind`, `measure.until` after today); `failed_precondition` with
  reason `case_closed`, `step_not_allowed` (the ladder never runs back), `approver_required`,
  `same_approver`, `approver_not_allowed` or `approval_pending` (a step of the case already waits for
  approval). With governing on, `secondApproverId` names the first approving step of the chain and must
  fill its role (`approver_not_allowed` otherwise).
- **A fine lives in the government's fines system.** A case keeps its reference, amount and status:
  `amountMinor` is integer minor units in the profile's `fineCurrency`. Never shown on the public
  register, like the notice, the finding's words and the score.
- A step moves the case's `ladderStep` and next deadline (a notice or a warning: the corrective
  period; a fine: its due date; a measure: its end) and the counts everywhere they are shown: the
  rail's badge (`session.counts.cases`), the wall, the overview, an office's or an area's drawer,
  the map. A closed case leaves "open" and joins "closed this year".
- The legal reference and the reference prefixes (case, inspection, fine, measure decision) are
  the authority's own configuration.

### SAFEGUARDING (`VITE_OVERSIGHT_DATA_SAFEGUARDING`)

Counts and times only. A case, its category, its notes and every name stay with the academy's
safeguarding lead; nothing of them ever reaches the authority, and nothing flows back.

<!-- gen:routes:start safeguarding -->
| Method | Route | Level | Who | Write | Wire | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| `getSafeguarding({ scope? })` | `GET /oversight/safeguarding` | C | `safeguarding` section | no | 200; session official; query `scope` | `kpis` (concerns raised in 30 days, triaged on time over 12 months as a rate with its part and base, triage overdue now, referrals in 30 days and whether all were in time, academies with a named lead, training coverage of staff), `overdue[]`, `byOffice[]` (one row per office wholly in view), `bySeverity[]` (triage times by the severity set at triage; the whole jurisdiction only), `byAcademy`, `restrictedTo`, `withoutLead`, `can { viewByAcademy, askForLead }` |
| `listSafeguardingAcademies({ scope?, sort?, cursor?, limit? })` | `GET /oversight/safeguarding/academies` | C | `safeguarding` section, and the safeguarding role (`viewSafeguardingByAcademy`) | no | 200; session official; query `scope`, `sort`, `cursor`, `limit` | `Page<SafeguardingAcademyRow>`, the table "By academy": `scope` as the view's, `sort` `overdue` (triage overdue first, then most concerns: the default where triage times are shared, `invalid_argument` where they are not), `concerns` (most concerns in 30 days first: the default where they are not shared) or `training` (lowest training coverage first, an academy with no staff last); a tie keeps the default order. `limit` 1 to 100, default 25. `total` is every academy in view, the ones the sample cannot name included. `permission_denied` for anyone who may not see it by academy (the view says `byAcademy: null`) |
| `requestSafeguardingLead({ academyId })` | `POST /oversight/safeguarding/lead-requests` | B | `can.viewSafeguardingByAcademy` (the safeguarding role) | yes | 200; session official; body `academyId`; `X-Oversight-Request`, `Idempotency-Key` | "Ask for a lead": adds the standard "a safeguarding lead is named" to the academy's requirements, due in 14 days; the academy sees who asked. Answers the academy's row with `asked { on, dueOn, by }` |
| `contactSafeguardingLead({ triageId })` | `POST /oversight/safeguarding/lead-contacts` | B | `can.askForLead` (the safeguarding role) | yes | 200; session official; body `triageId`; `X-Oversight-Request`, `Idempotency-Key` | "Contact the academy's lead" on an overdue triage (board CcSafeguarding): sends the academy's safeguarding lead the message the app drafted from the alert's own figures (raised, severity, due, hours over): counts and times only, no record, category, note or name. Answers `{ triageId, at, by }`; the overdue triage then carries `leadContact { at, by }`. `not_found` for a triage out of reach or not overdue (and while triage times are not shared), `permission_denied` without the capability; `failed_precondition`: `no_lead` (ask for one instead), `already_contacted`. In the demo nothing is sent and only who and when are kept |
| `getReferralHandoff()` | `GET /oversight/safeguarding/referral` | C | `safeguarding` section | no | 200; session official | how a mandatory report reaches the authority: the pack's clocks by severity (hours to triage, hours to report after triage), the minutes before the deputy is called, the referrals of the last 30 days and by office as safety counts (exact from an office up, banded below), whether all were within time (`null` where triage times are not shared), the late count for the safeguarding lead only, and a sample of the academy's record (the body, a masked reference, when, severity and triage time, the academy code the count event carries). No case, child, reporter, body's reply or case id exists in it |
<!-- gen:routes:end -->

Details the server must honour:

- **By academy is for the safeguarding role only.** With `can.viewSafeguardingByAcademy`,
  `byAcademy` holds a row per academy with exact counts of alerts (never of cases): concerns in 30
  days, triaged in time as `onTime` of `of` (small bases are counts, never a rate), overdue now with
  its due time, referrals, whether a lead and a deputy are named, training coverage. For everyone
  else `byAcademy` is `null` and `restrictedTo` is the official to ask. A triage overdue now names
  its academy to the safeguarding role only (`overdue[].academy` is `null`, `restricted: true`).
- **Below the level of an office** every count is a band (`SafetyCount`) and every rate is
  `tooFew`, for every role. At an office and above the counts are exact and the triage rate is
  shown whatever its base, because its base is itself a safety count that is exact there (`SafetyRate`;
  **DPO to confirm** with the banding level).
- **Which academies name no lead is a public fact** (the register shows it), so `withoutLead` goes
  to every role with the section; `canAsk` is true for the safeguarding role only. Asking does not
  change the count: an academy counts as having a lead when it names one.
- `requestSafeguardingLead` answers `permission_denied` without the capability, `not_found` outside
  reach, `failed_precondition` with reason `lead_already_named` or `already_asked`.
- **Triage times are shared only once the authority's signed privacy assessment covers them.**
  `triageTimes` is `shared` or `not_shared`. Where it is `not_shared` the server sends no triage
  time at all: `kpis.triage`, `kpis.triageOverdueNow` and `kpis.referralsAllWithinTime` are
  `null`, as are each office's and each academy's triage fields; `overdue` and `bySeverity` are
  empty. The same holds outside this call: `triagedOnTime` and `referrals.allWithinTime` are
  `null` on the wall, the overview and the minister's report, the Assistant's safeguarding answer
  has no triage row, and no alert is raised from a triage time (its id answers `not_found`).
- Severity (`immediate`, `high`, `medium`, `low`) is set by the academy's lead at triage and sets
  the time allowed; it is the only thing about a concern that is ever sent, and only in totals.

### PARTICIPATION (`VITE_OVERSIGHT_DATA_PARTICIPATION`)

Athletes by sport, age band, gender and place, and the pathway of a sport for its federation.
Counts of children: level B and C, suppressed by the server.

<!-- gen:routes:start participation -->
| Method | Route | Level | Who | Write | Wire | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| `getParticipation({ period?, sport?, scope?, gender?, age?, reportsThrough? })` | `GET /oversight/participation` | B | `participation` section | no | 200; session official; query `period`, `sport`, `scope`, `gender`, `age`, `reportsThrough` | the filters as applied, the place (academies, athletes), the KPIs (active athletes and their change on the year before, girls and boys, new registrations, how many still train after 12 months, attendance), the table by sport and age band with its totals and what suppression did (`underFloor`, `secondary`), girls' share by sport, active athletes by month for 24 months with the girls among them, and the retention of the cohort that joined a year ago by area. `scope` is an office or an area inside reach (`not_found` otherwise); `invalid_argument` for an unknown sport, age band, gender, channel or period. A combination that would show fewer than the floor is not an error: the answer is the last view that could be shown, `applied`, and `refused { reason: group_too_small, asked, widen[] }` with up to two ways to widen it (clear one filter, or take the office around an area) |
| `getPathway({ sport? })` | `GET /oversight/participation/pathway` | C | `participation` section | no | 200; session official; query `sport` | for one sport (only swimming has a pathway; `failed_precondition` `no_pathway` otherwise): academies in it, athletes, coaches and how many hold the federation's licence, nominations this term; athletes at each stage counted once at the highest, with the share that moves on; the squads by age band with the floor and secondary suppression; coaches by licence level; academies with whether they nominated; and the nominations as a masked reference (`ATH-•••• 2290`), the academy, the age band, the date of the guardian's consent and the registration status. A nomination without the guardian's consent never reaches the authority |
<!-- gen:routes:end -->

Details the server must honour:

- **Filters are applied in a fixed order** (sport, place, channel, gender, age); the first that would show
  a group of fewer than the floor (and more than none) stops the rest. A group of none names nobody.
- **Secondary suppression** hides the next smallest cell of a row or column that has exactly one hidden
  cell, so a total can never give a hidden cell away; totals are true. A rate whose part or rest is under
  the floor is `tooFew`.
- **A person is never named.** A nomination is a reference; the name is in the federation's registration
  system, reached through its own link (the screen's "Open in registration").
- Exports of these tables go through `requestExport` with the report's id (the server makes the file) and carry the same marks as
  the screen; there is no unsuppressed export.

### CALLS (`VITE_OVERSIGHT_DATA_CALLS`)

The call centre's desk (board CcCallCentre): look an academy up on the public facts, log a complaint,
log an operator the register does not know, and hand a safety concern to the child protection line.

<!-- gen:routes:start calls -->
| Method | Route | Level | Who | Write | Wire | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| `getCallDesk()` | `GET /oversight/calls/desk` | A | `calls` section | no | 200; session official | the desk (section 10.1): the provider's status (`up`, `degraded`, `down`), the agent's availability, the queue of ringing calls, `waiting { count, oldestWaitSeconds }` (the queue as the server counts it, for an agent on a call: how many ring and how long the oldest has rung), the agent's own call or none, the last five finished, `retryAfterSeconds` (poll hint), and the operator, the relations and topics, the authority's emergency numbers and child protection line, what this official logged, `can.log`. `call` is deprecated (the old always-open call): read `session` |
| `answerCall({ callId })` | `POST /oversight/calls/:callId/answer` | B | `can.logCalls` | yes | 200; session official; `X-Oversight-Request`, `Idempotency-Key` | a ringing call becomes `open`. `not_found` for a call that has not started or is not this agent's; `failed_precondition` `call_not_ringing`, `agent_busy`, `agent_unavailable`, `provider_down`. Answering one's own open call again answers it as it is |
| `endCall({ callId, outcome })` | `POST /oversight/calls/:callId/end` | B | `can.logCalls` | yes | 200; session official; body `outcome`; `X-Oversight-Request`, `Idempotency-Key` | `outcome`: `resolved`, `passed_on`, `no_action`, `dropped`. The call is `wrapping` (logs still link) and ends by itself. `failed_precondition` `call_not_open`; ending a call that is over answers it unchanged |
| `setAgentAvailability({ availability })` | `PUT /oversight/calls/agent/availability` | B | `can.logCalls` | yes | 200; session official; body `availability`; `X-Oversight-Request`, `Idempotency-Key` | `available`, `away` (a short break) or `offline` (off the desk): an agent who is not available is offered no calls; `busy` is the server's, answered while on a call whatever was set (the choice is kept for after it). Answers the desk (with `waiting`) |
| `lookupCallAcademy({ query })` | `GET /oversight/calls/academies` | A | `calls` section | no | 200; session official; query `query` | a name (any language) or a licence number, at least 2 characters; up to five matches (name, number, area, licence status, sports). `outcome: none` is an answer: no academy of the register, past or present, has it |
| `getCallAcademy({ academyId })` | `GET /oversight/calls/academies/:academyId` | A | `calls` section | no | 200; session official | the academy's public register entry exactly as a family sees it (no score, no numbers about children or staff), what to say as catalogue sentences (`say`, `ifAsked`, `existingMembers`) worked out from the licence and any measure, the complaints already logged (twelve months and the list), and where a complaint goes and within how many working days the academy is told |
| `logComplaint({ callId?, academyId, relation, topic, text, callbackNumber?, academyMayBeTold })` | `POST /oversight/calls/complaints` | B | `can.logCalls` | yes | 201; session official; body `callId`, `academyId`, `relation`, `topic`, `text`, `callbackNumber`, `academyMayBeTold`; `X-Oversight-Request`, `Idempotency-Key` | `text` 20 to 1000 characters, in the caller's words; the server refuses a text that holds an address or a number. The callback number is kept masked; the number as typed is not stored. `academyMayBeTold` false logs the complaint and tells nobody. Answers the complaint with its reference (`CMP-2026-0332`) Takes an optional `callId` (the agent's own `open` or `wrapping` call, else `not_found` / `failed_precondition` `call_not_open`) and links to it |
| `logUnlicensedOperator({ callId?, description, callbackNumber? })` | `POST /oversight/calls/unlicensed` | B | `can.logCalls` | yes | 201; session official; body `callId`, `description`, `callbackNumber`; `X-Oversight-Request`, `Idempotency-Key` | where it trains and what it is called, 20 to 500 characters; raises one serious alert for licensing Takes an optional `callId` (the agent's own `open` or `wrapping` call, else `not_found` / `failed_precondition` `call_not_open`) and links to it |
| `logSafetyCall({ callId?, academyId?, handling })` | `POST /oversight/calls/safety` | C | `can.logCalls` | yes | 201; session official; body `callId`, `academyId`, `handling`; `X-Oversight-Request`, `Idempotency-Key` | `handling`: `transferred` or `self`. A time and a count: no name, no detail. Raises one serious alert and counts as one more concern raised for the safeguarding lead (national, and the academy's own row when the caller named it). The academy is not told by this call Takes an optional `callId` (the agent's own `open` or `wrapping` call, else `not_found` / `failed_precondition` `call_not_open`) and links to it |
<!-- gen:routes:end -->

### REPORTS (`VITE_OVERSIGHT_DATA_REPORTS`)

Aggregated and suppressed figures, exactly as on the screens. There is no unsuppressed export.

<!-- gen:routes:start reports -->
| Method | Route | Level | Who | Write | Wire | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| `listReports()` | `GET /oversight/reports` | C | `reports` section | no | 200; session official | `groups[]` (licensing, people, safety, participation, inspections and cases) of `ReportCard { id, titleKey, descriptionKey, starred, lastRun, locked, restrictedTo?, formats, childrenFigures, target? }`, `composed[]` (reports made from others and saved views: the minister's monthly report, licences expiring), `scheduled[]`, `counts`, `canExport` |
| `getMinisterReport({ month? })` | `GET /oversight/reports/minister` | C | `reports` section, whole jurisdiction | no | 200; session official; query `month` | the two-page monthly report as data: headline numbers, three headlines as kinds with values, bands and bands by office, licences and expiry buckets, inspections and the visits of the issue day, participation by sport, age and gender (`Count`, `Rate`), girls in the smallest sports by age band with secondary suppression and true totals, safety as `SafetyCount`s, cases, what changes next month, who prepared and checked it, and the footer facts as flags. A month without a report, or an official who sees only a part of the jurisdiction: `not_found` |
| `recordReportExport({ reportId, format })` | `POST /oversight/reports/:reportId/exports` | C | `can.exportReports` | yes | 201; session official; body `format`; `X-Oversight-Request`, `Idempotency-Key`; deprecated | **Deprecated: use `requestExport` (8.2), which makes the file on the server.** Records who exported what, when and in which format, and answers the line. `not_found` for an unknown report, `invalid_argument` for a format the report is not made in, `permission_denied` for a report that is another role's. Also the call of every screen's Export (ids `export_register`, `export_overview`, `export_national`, `export_compare`, `export_corrective`, `export_safeguarding`, `export_rulebook`, `export_roles`, `export_approvals`, `export_bands` (the overview's Bands chart, an academy count): CSV and PDF (the print page, made on the device from the same table), no catalogue card, not counted in `counts.reports`; Cases' Export records its catalogue report `cases_enforcement`); every export also writes a line of the audit log (`kind: export`, `exported_report` with the export's id and format, and what the file holds: small cells cut, no figures about children, or counts and times only). The file is the app's: a sample made from what the screen shows, never from the server |
| `listReportExports({ reportIds?, cursor?, limit? })` | `GET /oversight/reports/exports` | - |  | no | 200; session official; query `reportIds`, `cursor`, `limit` | the one log: a job's line gains `exportId`, `state` and `expiresAt`; there is no second list (`listExports` is this call). A `Page` of the lines, newest first (`cursor`, `limit` 1 to 100, default 25; `total` is every line the filter keeps; `reportIds` keeps only the lines of those reports), with `thisMonth` and `keptYears` on every page |
| `setReportStarred({ reportId, starred })` | `PUT /oversight/reports/:reportId/star` | B | `reports` section | yes | 200; session official; body `starred`; `X-Oversight-Request`, `Idempotency-Key` | a star is the official's own; nobody else sees it |
| `getReport({ reportId, scope? })` | `GET /oversight/reports/:reportId` | C | `reports` section | no | 200; session official; query `scope` | one report of the catalogue as data (every report but the minister's, which has `getMinisterReport`), cut to the caller's reach before anything is counted: the card's group, period, `figures[]` (a headline value as a `ReportCell`) and `sections[]` (columns, rows with one `ReportCell` each, a total row marked, an optional note), `suppression` (`underFloor`, `hidden`; `null` when the report holds no figures about children), `namedRecordBehindRequest` (the report counts adults and the named record is asked for through a request), `triageTimes` (`shared`, `not_shared` or `null`), `formats`, `canExport`, `canSchedule`, who it was worked out for, and the footer facts as flags. A `ReportCell` is `number`, `percent`, `count`, `rate`, `safety`, `minutes`, `days`, `date`, `office`, `academy`, `sport`, `age`, `word` or `none`: counts of children are `count` / `rate` already suppressed by the server (floor, secondary suppression, rate base), safety is `safety` (banded below an office), and no cell holds a name. Labels are catalogue keys (`OVERSIGHT_TEXT_KEYS.reportLabel`, `reportWord`). `not_found` for an unknown report or the minister's, `permission_denied` for the safeguarding lead's report for anyone else. `scope` (an office or an area inside reach) narrows the report to it before anything is counted, for the reports of `REPORT_EXPORT_FILTERS` (cases, participation, the map's figures): `invalid_argument` (field `scope`, reason `unknown_filter`) for one that takes none, `not_found` outside reach |
| `getReportScheduleOptions()` | `GET /oversight/reports/schedule/options` | B | `can.exportReports` | no | 200; session official | what the "Schedule a report" sheet offers: the reports the caller may schedule (the safeguarding lead's only for the safeguarding lead), the officials who may open reports, the roles that hold at least one of them (with how many), the domains a shared mailbox may be at (`addressDomains`, the authority's own), the language editions of the authority, its time zone and the most recipients one schedule may have, every kind of recipient counted together |
| `scheduleReport({ reportId, schedule, recipients, format, editions, sendNow? })` | `POST /oversight/reports/schedules` | B | `can.exportReports` | yes | 201; session official; body `reportId`, `schedule`, `recipients`, `format`, `editions`, `sendNow`; `X-Oversight-Request`, `Idempotency-Key` | schedules a report: `schedule` is every week on a weekday (1 Monday to 7 Sunday) or every month on a day from 1 to 28, at a time of the authority's day. Answers the `ScheduledReport` line: `revision`, recipients, who scheduled it, the first send worked out by the server and `lastSend: null`. `recipients` are officials, roles or shared mailboxes (`ReportRecipientInput`): sent as a link that needs sign-in, so every official, and every official of a role, must be able to open the report; an address must be at an allowed domain and never names a person (a reference to a child, a number that identifies someone). `invalid_argument` names the refused fields (`reportId`, `schedule`, `recipients`, `recipients.<index>` for one recipient, `format`, `editions`); the same schedule as one that exists is `failed_precondition` with reason `already_scheduled`; `not_found` for an unknown report; `permission_denied` for a role without `exportReports` or for another role's report. Written to the fixture state, so a replay of the key answers the first line and the demo's reset clears every schedule |
| `updateReportSchedule({ scheduleId, schedule, recipients, format, editions, revision? })` | `PUT /oversight/reports/schedules/:scheduleId` | B | `can.exportReports` | yes | 200; session official; body `schedule`, `recipients`, `format`, `editions`, `revision`; `X-Oversight-Request`, `Idempotency-Key`, `If-Match` | changes a schedule's times, recipients, format and editions (the report stays); every field is sent whole and validated as in `scheduleReport` (`invalid_argument` names `schedule`, `recipients`, `recipients.<index>`, `format`, `editions`). Answers the `ScheduledReport` line with its new `revision`. `aborted` with reason `stale_revision` when `revision` is not the current one (nothing is written); `failed_precondition` `already_scheduled` when the change makes it the same as another schedule; `not_found` for an id that is not scheduled; `permission_denied` without `exportReports`. A change that alters nothing answers the line unchanged. The sends already made stay in the record. Audited (`changed_report_schedule`) |
| `sendReportNow({ scheduleId })` | `POST /oversight/reports/schedules/:scheduleId/runs` | B | `can.exportReports` | yes | 201; session official; `X-Oversight-Request`, `Idempotency-Key` | sends the schedule's report once now, as well as at its times: answers the `ScheduledRun` (`trigger: "now"`) with a delivery per recipient (a role is resolved to its officials at this moment; an address is shown with its middle hidden). The deliveries move on the server's clock (`listScheduledRuns`, `retryDelivery`). `not_found` for an id that is not scheduled; `failed_precondition` with reason `no_recipients` when nobody receives it now (a role with no official who may open the report); `permission_denied` without `exportReports`. Audited (`sent_scheduled_report`) |
| `removeReportSchedule({ scheduleId })` | `DELETE /oversight/reports/schedules/:scheduleId` | B | `can.exportReports` | yes | 200; session official; `X-Oversight-Request`, `Idempotency-Key` | removes a schedule, a sample one or one made in the demo; the sends already made stay in the record. `not_found` for an id that is not scheduled |
| `listScheduledRuns({ scheduleId?, cursor?, limit? })` | `GET /oversight/reports/runs` | B | `can.exportReports` | no | 200; session official; query `scheduleId`, `cursor`, `limit` | `Page<ScheduledRun { id, scheduleId, reportId, titleKey, format, trigger: "schedule" or "now", at, deliveries[] }>`, newest first; `can.exportReports` |
| `retryDelivery({ id })` | `POST /oversight/deliveries/:id/retry` | B | the official who may see the delivery | yes | 200; session official; `X-Oversight-Request`, `Idempotency-Key` | asks again for a `failed` delivery: it is `queued` again and `attempts` goes up. `failed_precondition` with reason `not_failed` (queued or sent) or `hard_bounce` (not retried); `permission_denied` for a role that may not see the record; `not_found`; audited (`retried_delivery`) |
<!-- gen:routes:end -->

- A scheduled report: `schedule` (`month` with `dayOfMonth`, or `week` with `weekday`, and a time
  on the authority's clock), recipients (officials), format, language editions, `nextSend`,
  `lastSend { at, recipients, retried? { failedAt, reasonKey } }`. A send is a link that needs
  sign-in, never an attachment with figures.
- One report is listed and `locked` for everyone but the safeguarding role (triage times by
  academy); `restrictedTo` says whose it is.
- The footer of the minister's report is data (`aggregatedOnly`, `noChildNamed`, `floor`,
  `sampleData`): the app holds the words in each language.

### REQUESTS (`VITE_OVERSIGHT_DATA_REQUESTS`)

Named record requests: level D, the one place a record about one child can be read by the
authority. Even there a child is a reference (`ATH-•••• 7731`), never a name, at every scope.

<!-- gen:routes:start requests -->
| Method | Route | Level | Who | Write | Wire | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| `listRequests({ tab?, cursor?, limit? })` | `GET /oversight/requests` | B | `requests` section | no | 200; session official; query `tab`, `cursor`, `limit` | `Page<RequestRow>` newest first (a row's `pendingApprovalId` is the approval waiting on it, or `null`), `counts` per tab (`open`, `shared`, `refused`, `closed`, `all`), `summary { thisYear, shared, refused, open, awaitingApprover, awaitingAcademy, readableNow[] }`, `canRequest`, `canApprove` |
| `getRequestOptions()` | `GET /oversight/requests/options` | B | `can.requestRecords` | no | 200; session official | the kinds the pack allows (`incident_report`, `session_register`, `staff_credential`, `complaint_file`) with their scopes, `neverShared { medical, safeguarding }` as a flag, the legal bases in the authority's own words, `maxDays` 7, the reason's length, `downloadAllowed: false`, and the officials who may approve (never the caller; `senior` may approve identity) |
| `createRequest({ academyId, recordKind, scope, legalBasisId, reason, days, includeIdentity, download, approverId })` | `POST /oversight/requests` | D | `can.requestRecords` | yes, step-up `named_record` | 201; session official; body `academyId`, `recordKind`, `scope`, `legalBasisId`, `reason`, `days`, `includeIdentity`, `download`, `approverId`; `X-Oversight-Request`, `Idempotency-Key` | status `awaiting_approval`; the academy sees nothing until a second official approves |
| `approveRequest({ requestId, reason? })` | `POST /oversight/requests/:requestId/approve` | D | `can.approveRequests`, not the asker | yes, step-up `approval` | 200; session official; body `reason`; `X-Oversight-Request`, `Idempotency-Key`; may answer 202 (approval) | moves it to `awaiting_academy` (with `answerBy`); **nothing is shared yet**: the academy gets it and answers in its own console (`shareRequest`, `refuseRequest` of ACADEMY SIDE), and only that answer makes it `shared` or `refused`. Where an added chain governs `approve_request` (section 9) the answer is a `PendingApprovalAnswer` and the request stays `awaiting_approval` until the chain approves |
| `declineRequest({ requestId, reason? })` | `POST /oversight/requests/:requestId/decline` | D | `can.approveRequests`, not the asker | yes, step-up `approval` | 200; session official; body `reason`; `X-Oversight-Request`, `Idempotency-Key` | status `declined`; the asker sees the reason, the academy is told nothing |
| `getRequestView({ requestId })` | `GET /oversight/requests/:requestId/view` | D | the request's asker or approver | no, step-up `named_record` | 200; session official; deprecated | **Write:** no (logs an opening). **Deprecated: a GET that writes; use `openRequestView` (8.4).** The read-only record, the watermark payload (official, request number, the server's now), `readableUntil`, `daysLeft`, `download: false`, the places the opening was written (`logged`), and the opening itself |
| `openRequestView({ requestId })` | `POST /oversight/requests/:requestId/openings` | D | the request's asker or approver | yes, step-up `named_record` | 200; session official; `X-Oversight-Request`, `Idempotency-Key` | the same answer as `getRequestView` and the same errors, as the write it is: idempotent per intent, audited, the opening is written once per key (8.4). Needs a step-up like every named record |
| `listRequestOpenings({ requestId })` | `GET /oversight/requests/:requestId/openings` | B | `requests` section | no | 200; session official | who opened the record and when, newest first |
| `closeRequest({ requestId, how, reference?, note? })` | `POST /oversight/requests/:requestId/close` | D | `can.requestRecords` | yes | 200; session official; body `how`, `reference`, `note`; `X-Oversight-Request`, `Idempotency-Key` | after an academy refused: `close` (nothing more is asked; the refusal stays on the record of both sides) or `legal_channel` (an order is served outside Oversight and its reference, 3 to 40 characters, is recorded; the academy sees it). The note is for the authority's audit log only. `failed_precondition` `not_refused`; `invalid_argument` for a missing reference; writes an audit line |
<!-- gen:routes:end -->

Details the server must honour:

- **Never a child's name, in any answer of this domain.** A record about a child carries
  `athleteRef` and `identity { requested: false }`, or `{ requested: true, redacted: true }` when
  identity is in the scope: the academy shows identity to the requester inside its own secure
  view, and this contract still has no field for it. Medical details are never shared
  (`medicalShared: false`). Contract tests scan every answer for a field that could hold one.
- **Medical and safeguarding records are never shared through a request.** The kinds do not
  exist; asking for one is `invalid_argument` on `recordKind`.
- **Four eyes.** The approver holds `can.approveRequests`, has the academy inside reach and is
  never the asker (`failed_precondition` `same_approver` at creation, `own_request` at the
  decision, `approver_not_allowed` for an official who may not approve). A request with
  `includeIdentity` needs the senior approver, the chairman (`senior_approver_required`).
- `createRequest` answers, in this order: `permission_denied`; `not_found` outside reach;
  `invalid_argument` with field details (`recordKind`; `scope`, one record or one date up to
  today; `legalBasisId`; `reason` 20 to 500 characters; `days` 1 to 7; `download` must be false;
  `includeIdentity` only for a record about a child; `approverId`); `failed_precondition` with
  reason `no_licence_yet`, `same_approver`, `approver_not_allowed` or `senior_approver_required`.
- `approveRequest` / `declineRequest`: `permission_denied`, `not_found`, `invalid_argument`
  (declining needs a reason of 20 to 500 characters), then `failed_precondition`
  `not_awaiting_approval`, `own_request`, `senior_approver_required`.
- **The view.** Only for a `shared` request, only for its asker or its approver, only until its
  end: anyone else, and a request that was never shared, answers `not_found`; a request whose
  time is over answers `failed_precondition` with reason `expired` and the end in `details`
  (`readableUntil`). The reading time runs from the first opening, for `days` days. Every call is
  an opening, written to the authority's audit log, the academy's log, and the family's access
  log (a record about an adult: that adult's log). **A client never keeps the record**: the hook
  sets `gcTime: 0` and does not ask again behind the reader's back.
- A request row: number (also its id, with the authority's own prefix), kind, scope (a sentence
  of the sample world or the official's own line), academy, legal basis, the reason (the academy
  reads it word for word), asker, approver, status, days, `includeIdentity`, `download: false`,
  `answerBy`, `shared { at, by, familyTold }`, `refusal { at, by, reason }`, `declined`, first
  opening, `readableUntil`, `endedAt`, openings, a linked case, `can { approve, decline, openView }`.
- The rail's badge (`session.counts.requests`) counts requests waiting for an approver or for the
  academy, inside reach. An academy's `open.requests` counts those and the ones readable now.

### REGISTER (`VITE_OVERSIGHT_DATA_REGISTER`)

The public register. **No session**: these three calls work for anyone. Level A only.

<!-- gen:routes:start register -->
| Method | Route | Level | Who | Write | Wire | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| `searchRegister({ q?, sport?, areaId?, cursor?, limit? })` | `GET /register/academies` | A | anyone | no | 200; session none; query `q`, `sport`, `areaId`, `cursor`, `limit` | `Page<PublicRegisterCard>` by name, with `updatedAt`. A card carries `places`: one map point per branch (a venue, never an address), for the map beside the results. `q` is a name or a licence number. An area the jurisdiction does not have finds nothing |
| `getRegisterEntry({ slug })` | `GET /register/academies/:slug` | A | anyone | no | 200; session none | the card plus the standards result (the band as a word, the quarter it is for, a change with its reason), a measure in force in public words, the licence's conditions, statements about people, branches as places, final inspections, sports and ages, the academy's own website, whether it may show the badge. An academy without a licence (an applicant) is `not_found` |
| `getRegisterContext()` | `GET /register/context` | A | anyone | no | 200; session none | the authority, the public parts of the profile, the emergency numbers ("report a child in danger": numbers first), how to reach the authority, how many academies the register holds |
<!-- gen:routes:end -->

**Before the first full cycle.** `getRegisterContext().standardsResults` is `{ shown: true }`, or
`{ shown: false, from }` until the authority has finished its first full cycle of reviews and
appeals. While it is not shown no band word leaves the server: `band` is `null` on every card,
`standards` is `null` and `badge` is `false` on every entry. Licences, measures and final
inspections are public as always.

Never on the register, at any time: the score (the band is a word), any number about children or
staff, a person's name (a safeguarding lead is "named: yes or no", never who), a notice, a
finding's words, a fine, an inspection whose report is not final. A pause is said with its end
date and, while an appeal is being decided, "appeal in progress" with the day the authority
decides by. Contract tests refuse a `Count`, a `Rate`, a score or a person field in any answer.

### PORTAL (`VITE_OVERSIGHT_DATA_PORTAL`)

The free portal for an academy that does not run on Academorix. Its sign-in is **the academy's own
Academorix sign-in**, not a login of its own: the portal receives a hand-off from the academy's
identity carrying the **academy id and the role** (owner or admin), checks the academy reports to
this authority and opens a portal session (7.8.6). The portal's session names the academy, and no
request carries an academy id.

<!-- gen:routes:start portal -->
| Method | Route | Level | Who | Write | Wire | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| `getPortalApiGuide()` | `GET /portal/api` | A | public | no | 200; session none | how other academy software reports (board PortalApi): the schema the vendor writes to, how many academies report through each door (import API, portal, Academorix), the limits (requests a minute, how long a key lasts and overlaps its successor), the pack the figures answer and the next one, the floor and rate base from the profile, every error the API answers with (code, status and the numbers its sentence holds), the hard case of a vendor sending a child's name (the field path, never the name), a late report, the sandbox and the vendors' list with academies linked. Counts, statuses and documents only |
| `getPortalHome()` | `GET /portal/home` | B | the academy's owner | no | 200; session portal | the academy with its own band and score, the next quarterly report and whether it was sent, the last one, requirements with status and what each needs, findings to answer, the licence and its branches, documents sent, `academorixNote` |
| `getPortalReportForm()` | `GET /portal/reports/current` | B | the academy's owner | no | 200; session portal | the steps and the table to fill (athletes by sport, age band and gender; staff and credentials; incidents by kind), opened with the last report's numbers or the one already sent |
| `submitPortalReport({ athletes, staff, incidents, declaration, importFileId?, period? })` | `POST /portal/reports/current` | B | the academy's owner | yes | 200; session portal; body `athletes`, `staff`, `incidents`, `declaration`, `importFileId`, `period`; `X-Oversight-Request`, `Idempotency-Key` | answers a receipt: reference, time, `status: in_review`, and `authoritySees`, the athletes table as `Count` cells after suppression **Refusals are typed field errors** (section 10.6): `details[].reason` is `names_not_accepted`, `bad_header`, `duplicate_rows` or `out_of_period`, with `row` and `column` for an uploaded CSV; an optional `period` is checked against the form's |
| `listPortalCases({ cursor?, limit? })` | `GET /oversight/portal/cases` | A | portal session | no | 200; session portal; query `cursor`, `limit` | the cases against the academy signed in to the portal, each with the step an appeal may be filed against and whether the window is open, paged by cursor; the academy comes from the session |
| `fileAppealAsAcademy({ caseId, grounds, documentFileIds? })` | `POST /oversight/portal/cases/:caseId/appeal` | B | portal session (owner or admin) | yes | 201; session portal; body `grounds`, `documentFileIds`; `X-Oversight-Request`, `Idempotency-Key` | the academy files its own appeal (section 10.6). A case of another academy is `not_found`; the same rules and refusals as `fileAppeal`; documents are `appeal_document` files uploaded in the portal session. Answers `PortalAppeal` (the academy's own view: no committee, no recorder) |
| `getPortalAppeal({ caseId })` | `GET /oversight/portal/cases/:caseId/appeal` | B | portal session | no | 200; session portal | the academy's appeal against its own case; the decision and its reasons once it stands |
| `getPortalSession()` | `GET /portal/session` | B | the academy's owner or admin | no | 200; session portal | the portal's own session: authority, academy, role, the signed-in person, `via: "academy_identity"`, signed in, absolute and idle ends, `serverNow`; `401` (reasons as 7.8.1) when none |
| `beginPortalSignIn({ returnTo? })` | `POST /portal/sign-in` | - | public | no, no `Idempotency-Key` | 200; session none; body `returnTo`; `X-Oversight-Request`; service identity; provider side (not mapped by the HTTP adapter) | **Write:** no (state-bound). starts the hand-off: answers `handoff` with the address of the academy's own sign-in and a `state`, or `unknown_host`. Rate limited |
| `completePortalSignIn({ state, code?, error? })` | `POST /portal/sign-in/complete` | - | public | no, no `Idempotency-Key` | 200; session none; body `state`, `code`, `error`; `X-Oversight-Request`; service identity; provider side (not mapped by the HTTP adapter) | **Write:** no (state-bound). the hand-off's return: `signed_in` (academy, role, `returnTo`), `not_an_academy_owner` (the account owns or administers no academy that reports here), `handoff_failed` (reference) |
| `extendPortalSession()` | `POST /portal/session/extend` | - | the academy's owner or admin | no, no `Idempotency-Key` | 200; session portal; `X-Oversight-Request` | the keep-alive of the portal's session, the rules of `extendSession` |
| `signOutPortal()` | `POST /portal/sign-out` | - | the academy's owner or admin | yes | 204; session portal; `X-Oversight-Request`, `Idempotency-Key` | ends the portal session only; the academy's own sign-in is not touched |
<!-- gen:routes:end -->

- **Names are refused whole.** A submission with any field that could hold a child as a person
  (a name, a date of birth, an identity number, a phone, an address, a guardian) answers
  `failed_precondition` with reason `names_not_accepted` and the field path in `details`. Nothing
  of the body is kept or logged. The same rule holds for the import API.
- **True numbers in, suppression on receipt.** The academy enters every number, small ones
  included. `authoritySees` shows the cells under the floor and the cells hidden with them, with
  true totals.
- Rows that do not add up to their total are `invalid_argument` with reason `totals_mismatch`;
  other problems are `invalid_argument` with field details. A corrected report replaces the first
  until the authority has checked it.

### ASSISTANT (`VITE_OVERSIGHT_DATA_ASSISTANT`)

<!-- gen:routes:start assistant -->
| Method | Route | Level | Who | Write | Wire | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| `getAssistant()` | `GET /oversight/assistant` | A | `assistant` section | no | 200; session official | `enabled` (the authority agreed and the role may use it), `processedIn`, who can turn it on when it is off, the suggested questions (ids, text keys, and the names a question says: an academy, an official), the length of a free question. The brief of a visit is suggested only to an official whose role has inspections and whose reach holds the visit |
| `askAssistant(input)` | `POST /oversight/assistant/questions` | A, B, C | `can.useAssistant` | yes | 200; session official; body: the whole input; `X-Oversight-Request`, `Idempotency-Key`; deprecated | an `AssistantAnswer`: `answer`, `draft`, `refusal` or `unknown`. An answer or a refusal may carry `actions[]` (`AssistantAction { id, kind: "draft" }`): what it offers to draft, asked with `questionId: id`. A `draft` carries `AssistantDraft { titleKey, about?, visit?, sections[] { headingKey, style, lines[] { text, names?, sourceIds } }, send? { draftId, recipients[], sentAt } }`. Kept in the audit log **Deprecated** (section 10.7): one answer, no streaming and no Stop; use `startAssistantRun` |
| `startAssistantRun({ question, context? })` | `POST /oversight/assistant/runs` | A, B, C | `can.useAssistant` | yes | 202; session official; body `question`, `context`; `X-Oversight-Request`, `Idempotency-Key`; async (poll) | starts a question and answers `{ runId }` (section 10.7). The screening of `askAssistant` applies at the start (`person_in_text`); a child's name or a decision is a run that is `refused`, not an error. `resource_exhausted` reason `assistant_rate_limit` past six starts a minute (`retryAfterSeconds`); `assistant_off` |
| `getAssistantRun({ runId })` | `GET /oversight/assistant/runs/:runId` | A, B, C | `can.useAssistant` | no | 200; session official | state `running`, `answered`, `refused`, `stopped` or `failed`; the blocks written so far, the sources of them (`lookingAt`), the whole `answer` once finished, `draftRef`, `retryAfterSeconds` while running. Another official's run is `not_found` |
| `stopAssistantRun({ runId })` | `POST /oversight/assistant/runs/:runId/stop` | A, B, C | `can.useAssistant` | yes | 200; session official; `X-Oversight-Request`, `Idempotency-Key` | what is written stays, nothing more comes; a run already finished answers as it is |
| `sendAssistantDraft({ draftId, text? })` | `POST /oversight/assistant/drafts/:draftId/send` | B | `can.useAssistant`, and only a draft this official could be given | yes | 200; session official; body `text`; `X-Oversight-Request`, `Idempotency-Key` | the official sends a draft: `{ draftId, recipients[], sentAt }`. The server works the draft out again inside the caller's role and reach; a draft they could not be given, one that goes to nobody, and an unknown id are all `not_found`. `text` is the official's own wording, 1 to 4,000 characters (`invalid_argument`). Sent once: a second call answers the first sending. Recipients are adults and organisations only (an official, an academy). Kept in the audit log with who sent it |
<!-- gen:routes:end -->

Rules the server must honour:

- **Off until the authority agrees in writing** to where AI may process its figures
  (`profile.assistant.enabled`). While off: `can.useAssistant` is false for every role, the
  overview's `brief` is `null`, `getAssistant` says who can turn it on, and `askAssistant` answers
  `failed_precondition` with reason `assistant_off`. No figure goes to any AI service.
- **Only what the official may see.** An answer is made from figures already cut to the caller's
  reach and suppressed. A question about a place outside reach is a `refusal` with reason
  `outside_reach`; about figures outside the role, `outside_role`.
- **Every figure has its type and its source.** A table cell about children is a `Count`, a
  `Rate` or a `SafetyCount`; each block names its sources; each source has a level (A, B or C,
  never D) and a link (an app route or a drawer reference).
- **Never a child's name.** A question that asks who a child is, or for a named, medical or
  safeguarding record, is a `refusal` with reason `child_name` and a pointer to the named record
  request flow. What it may still say is the banded count the academy's page shows.
- **Never an enforcement decision** (`enforcement_decision`), and **drafts only**: a draft is
  marked `reviewRequired` and is visible to its author until a person sends it.
- **A person sends, never the Assistant.** A draft that goes to someone has `send`; nothing leaves
  until the official calls `sendAssistantDraft`, and the answer says who it went to and when. A
  draft never holds a figure about children. The drafts are: a reminder to the academies an
  answer named (offered under that answer), the brief of a planned visit for its inspector
  (Standing, Check on site, sources), and a case summary with the facts and the steps the pack
  allows (offered under the refused "should we fine them?"; it is for the official and is not
  sent). The case summary states no recommendation.
- A question it cannot answer from the figures is `unknown`. It does not guess.

### SETUP (`VITE_OVERSIGHT_DATA_SETUP`)

An authority's first days: what the overview shows before the first night of figures.

<!-- gen:routes:start setup -->
| Method | Route | Level | Who | Write | Wire | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| `getFirstRun()` | `GET /oversight/setup/first-run` | B | `overview` section | no | 200; session official | the guide's steps done, when the first figures are worked out, academies invited / linked / on the portal / waiting (cut to reach), the standards pack in force (version, published on, number of standards), what the linked academies were asked for, and the invited academies that have not accepted by name with the reminder sent since and `canRemind`. `failed_precondition` with reason `setup_finished` once set-up is over. Holds no figure about children |
| `remindWaitingAcademies()` | `POST /oversight/setup/reminders` | B | `can.planLicences` | yes | 200; session official; `X-Oversight-Request`, `Idempotency-Key` | sends the invitation again to every invited academy inside reach that has not accepted; answers the new `SetupWaiting`. `permission_denied` without the capability; `failed_precondition` with reason `setup_finished`, `nothing_waiting` or `already_reminded` (one a day) |
<!-- gen:routes:end -->

An academy outside the caller's reach is neither named nor counted.

### STANDARDS (`VITE_OVERSIGHT_DATA_STANDARDS`)

What academies must meet, as versioned packs; one standard; publishing a version; the rulebook.
Level B throughout: every figure counts academies, adults or sessions, never children, and no
response has a field for a child. A pack is the whole authority's; figures are still cut to the
caller's reach (whole offices) and an academy is named only inside it. A change is drafted by one
official and takes effect only after a second one approves (four eyes). The version in force is
kept and never edited.

<!-- gen:routes:start standards -->
| Method | Route | Level | Who | Write | Wire | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| `listStandardPacks()` | `GET /oversight/standards/packs` | B | `standards` section | no | 200; session official | the pack in force, the draft of the next version (its status follows the publication: `draft`, `awaiting_approval`, `published`) and another authority's pack the officials may read (`foreign`); each with its version, dates, standards, pillars, gates and the academies it is asked of inside reach; the number of rules for the tab beside the packs |
| `compareStandardPacks({ from?, to? })` | `GET /oversight/standards/compare` | B | `standards` section | no | 200; session official; query `from`, `to` | two versions of the authority's pack side by side (the version in force and the draft of the next by default): both pack cards, totals of standards, gates and points per version, one row per pillar (points, gates) and one per standard (`weight`, `gate`, `renewal`, `grace` (`keep` or `none`; `null` for a standard with none), `measure` (a catalogue sentence) and `verifiers` (who verifies the evidence: the assigned reviewer) as `{ from, to }`, `null` where a version has no such standard; `differs` names the fields that differ and `changed` is true when any does), changed rows first, `changed` and `unchanged` counts. Built from the same pack views the Standards page shows, so a gate or a grace saved into the draft shows as a change and `changed` always equals the number of standards the draft's change list touches. `not_found` for an id that is no pack of this authority; `invalid_argument` for the same pack twice or another authority's pack (no pillars or points here) |
| `getStandardPack({ packId })` | `GET /oversight/standards/packs/:packId` | B | `standards` section | no | 200; session official | the pack's standards pillar by pillar (key, title key, evidence source, renewal, points, gate, verifiers, `changed`, `canOpen`); a draft adds its changes against the version in force (before, after, effect, why, by, at) and its publication; another authority's pack is one flat list with no points, its owner and contact, `countsInScore: false`; `can { draftChange, publish, approve }`. `not_found` for an id that is not a pack of this authority |
| `getStandard({ standardId })` | `GET /oversight/standards/:standardId` | B | `standards` section | no | 200; session official | its place in the pack, `pendingApprovalId` (a change waiting for approval, or `null`), pillar, weight, gate, source, renewal, verifiers; the facts academies read (what it asks, who it applies to, measure, grace, the article of the authority's law, evidence reuse); what one linked academy sees today (`null` outside reach); how academies meet it (met, not met, not yet known, the named ones inside reach with their case only for a role that opens cases, the rest by office, why some are not known); activity; the last two versions side by side; the draft's change of it. `not_found` for an unknown key and for another authority's standard |
| `getStandardChangeEffect({ standardId, gate, grace })` | `GET /oversight/standards/:standardId/change-effect` | B | `can.draftStandards` | no | 200; session official; query `gate`, `grace` | what the change would do today, before it is saved: academies that would move to the lowest band, adults inside the grace, by office, the named ones inside reach and how many more |
| `saveStandardChange({ standardId, gate, grace, why, revision? })` | `PUT /oversight/standards/:standardId/draft-change` | B | `can.draftStandards` | yes | 200; session official; body `gate`, `grace`, `why`, `revision`; `X-Oversight-Request`, `Idempotency-Key`, `If-Match`; may answer 202 (approval) | saves the change into the draft of the next version; values equal to the version in force take it out again. `invalid_argument` for a reason outside 10 to 500 characters, a grace the standard does not have, or `nothing_changed`; `failed_precondition` `approval_pending` while a change of the standard waits for approval and `publication_pending` once the draft was sent for publication. Audited |
| `getPackPublish({ takesEffect?, graceDays?, noticeOn? })` | `GET /oversight/standards/draft/publish` | B | `standards` section | no | 200; session official; query `takesEffect`, `graceDays`, `noticeOn` | everything the publish steps show, worked out for the dates asked about: the changes, the plan (notice days, end of the grace, the earliest date, `tooSoon`), the notice as academies read it, the predicted effect (academies, adults due, coverage now and after), the second approver, the checks, the publication on record, `can { publish, approve }`. A screen never does date sums |
| `requestPackPublication({ revision, takesEffect, graceDays, noticeOn? })` | `POST /oversight/standards/draft/publication` | B | `can.draftStandards` | yes | 200; session official; body `revision`, `takesEffect`, `graceDays`, `noticeOn`; `X-Oversight-Request`, `Idempotency-Key`, `If-Match`; may answer 202 (approval) | the first approval. `invalid_argument` `notice_too_short` for a date sooner than the notice rule allows, a grace not in the list or a notice in the past; `aborted` when the draft changed since `revision`; `failed_precondition` `publication_pending` when already asked. Audited. Where an added chain governs `publish_pack` (section 9) the answer is a `PendingApprovalAnswer` and nothing is asked until the chain approves |
| `approvePackPublication()` | `POST /oversight/standards/draft/publication/approval` | B | `can.approveStandards` | yes, step-up `approval` | 200; session official; `X-Oversight-Request`, `Idempotency-Key` | the second approval: the version is published and academies are told. `failed_precondition` `same_approver` for the official who asked, `nothing_to_approve` otherwise. Audited with both names |
| `getRulebook()` | `GET /oversight/rulebook` | B | `standards` section | no | 200; session official | the rules behind the standards: number, title key, standards, since, version, who it applies to (a count of academies inside reach and a scope), status (`in_force`, `draft` with the version being drafted, `upcoming`), drafts in review, where the legal references come from |
| `getRule({ ruleId })` | `GET /oversight/rulebook/:ruleId` | B | `standards` section | no | 200; session official | the rule's summary, legal reference, who it applies to as tags, its versions newest first, and its draft: the changed articles, who it changes (academies, would fall below, by office with sessions), notice, the approval steps, `can { send, discard }`. `not_found` for an unknown rule |
| `sendRuleDraft({ ruleId })` | `POST /oversight/rulebook/:ruleId/draft/send` | B | `can.draftStandards` | yes | 200; session official; `X-Oversight-Request`, `Idempotency-Key` | sends the draft to its approver. `failed_precondition` `no_draft` |
| `discardRuleDraft({ ruleId })` | `DELETE /oversight/rulebook/:ruleId/draft` | B | `can.draftStandards` | yes | 200; session official; `X-Oversight-Request`, `Idempotency-Key` | drops the draft; the version in force stays. `failed_precondition` `no_draft` |
<!-- gen:routes:end -->

Capabilities: `draftStandards` (head of licensing, analyst) and `approveStandards` (chairman).

### EVIDENCE (`VITE_OVERSIGHT_DATA_EVIDENCE`)

What academies sent for the authority's standards, waiting for a decision, and the review of one
item. Level B: an item is about an academy and its adults, never a child. A document is never
part of a read: it opens only through a signed link that lasts five minutes, every opening is
recorded in the academy's log and the official's, and download is off. Evidence that names a
child is returned unread and taken out of the authority's store.

<!-- gen:routes:start evidence -->
| Method | Route | Level | Who | Write | Wire | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| `getEvidenceAccess()` | `GET /oversight/evidence/access` | B | any signed-in official | no | 200; session official | whether reviews are the caller's, who reviews (adults by name) and who gives the role: what an official without the role is told |
| `listEvidence({ tab?, q?, scope?, pillar?, source?, reviewer?, cursor?, limit? })` | `GET /oversight/evidence` | B | `evidence` section | no | 200; session official; query `tab`, `q`, `scope`, `pillar`, `source`, `reviewer`, `cursor`, `limit` | the queue inside reach, oldest first and safety items first among those that wait the same time (`decided` newest first); rows with the academy, standard, context, source, waiting minutes by the server's clock, `overTarget`, reviewer, status, `canReview`; `summary { waiting, overTarget, targetDays, escalated }` (waiting is the rail's badge and does not move with a filter); this week's figures (`reviewers` only for an official who sees the whole jurisdiction); the caller's own openings today; `oldestId`. `not_found` for an office outside reach |
| `getEvidenceItem({ itemId })` | `GET /oversight/evidence/:itemId` | B | `evidence` section, item in reach | no | 200; session official | the row plus the document's name and file facts (never its content), what the academy entered (references masked to the last four, money as minor units in the profile's currency), what to check, the decisions the caller may record, the decision on record with the reason the academy sees, the neighbours in the queue, `can { open, returnUnread }`. The reviewers' note is never sent back. `not_found` outside reach |
| `openEvidenceDocument({ itemId })` | `POST /oversight/evidence/:itemId/openings` | B | `can.reviewEvidence`, item in reach | yes, step-up `named_record` | 200; session official; `X-Oversight-Request`, `Idempotency-Key` | the opening (`expiresAt`, `lastsSeconds`, `download: false`, its id) and `fileId`, the stored file behind it: the app asks `createDownload` for the signed link (5 minutes, never cached, opened in a new tab); the opening is written to both logs. `failed_precondition` `document_removed` when there is no file or it was returned unread |
| `decideEvidence({ itemId, decision, reason?, note?, revision? })` | `POST /oversight/evidence/:itemId/decision` | B | `can.reviewEvidence`; an escalated item needs `can.resolveEscalatedEvidence` | yes | 200; session official; body `decision`, `reason`, `note`, `revision`; `X-Oversight-Request`, `Idempotency-Key`, `If-Match` | `approve`, `ask_again`, `reject` or `escalate` (not offered to whoever resolves escalations). `ask_again` and `reject` need a reason of 10 to 500 characters, which the academy sees; `note` is for reviewers only. The academy's requirement and the queue's count change with it. `failed_precondition` `already_decided`. Audited |
| `returnEvidenceUnread({ itemId })` | `POST /oversight/evidence/:itemId/return-unread` | B | as `decideEvidence` | yes | 200; session official; `X-Oversight-Request`, `Idempotency-Key` | the document names a child: closed at once, returned to the academy, removed from the authority's store; the opening and the return stay in both logs. `failed_precondition` `already_decided` |
<!-- gen:routes:end -->

Capabilities: `reviewEvidence` (head of licensing, inspectors) and `resolveEscalatedEvidence`
(head of licensing). `session.counts.evidence` is the number waiting inside reach.

### ACCESS (`VITE_OVERSIGHT_DATA_ACCESS`)

Who signs in, what each role may do, who approves what, who covers for whom (boards CcRoles and
CcApprovalChain). Adults who work for the authority, by name, on their own authority's screens.
Nothing here is about a child. Opened from the Settings window, never a rail section.

<!-- gen:routes:start access -->
| Method | Route | Level | Who | Write | Wire | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| `getAccess()` | `GET /oversight/access` | B | `can.viewAccess` (`settings` section) | no | 200; session official | the roles with how many people hold each, the matrix (15 abilities by 10 roles, each cell yes / no / a limit / one sport), the one official who needs someone (`attention`), how many offices exist, the approver, and what the invite form may offer (email domains, roles, days an invitation works, offices with how many academies each oversees); `can.invite`, `can.export`. The members themselves are `listMembers`, a page at a time |
| `listMembers({ state?, source?, q?, cursor?, limit? })` | `GET /authority/members` | B | `can.viewAccess` (`settings` section) | no | 200; session official; query `state`, `source`, `q`, `cursor`, `limit`; service identity | the authority's members as `AccessOfficial` rows, a cursor page with the server's `total` for the query: main role, extra roles, `reach` (`all`, one office, offices, areas, sports, or an outside reviewer's one sport), sign-in method keys and whether a passkey exists (never a credential), last active, `blocked` (no second factor left), `status` (`active`, `waiting_approval`, `removal_waiting`, `suspended`), `source` (`invite`, `sso`, `scim`), the member's `revision` (send it back with `updateOfficial`), per-row `can.remind` / `can.remove` / `can.resend` and, while a resend is too soon, `resendAt`. `state` (a status, or `blocked`), `source` and `q` (a word of the name or of the address an invitation went to, 1 to 80 characters) narrow it on the server. `invalid_argument` (fields `limit`, `state`, `source`, `q`, `cursor`) |
| `getMember({ officialId })` | `GET /authority/members/:officialId` | B | `can.viewAccess` (`settings` section) | no | 200; session official; service identity | one member as `listMembers` shows them, with the `revision` an edit sends back (`updateOfficial`). `not_found` for an id that is not on the list |
| `getMyOfficialPhoto()` | `GET /authority/me/official-photo` | B | any signed-in official (their own) | no | 200; session official; service identity | the member's own official photo: `state` (none, pending, approved, refused), whether an approved one is in use, when it was sent and decided, a refusal's reason |
| `submitOfficialPhoto({ fileId })` | `POST /authority/me/official-photo` | B | any signed-in official (their own) | yes | 200; session official; body `fileId`; `X-Oversight-Request`, `Idempotency-Key`; service identity | sends the member's uploaded photo (purpose `official_photo`, private, `clean`) for an administrator's approval; replaces a waiting one; an approved one stays in use until the new one is approved. A file not the caller's own is `not_found`; another purpose `invalid_argument` reason `wrong_purpose` |
| `listOfficialPhotoReviews()` | `GET /authority/official-photos/waiting` | B | an administrator (`can.manageAccess`) | no | 200; session official; service identity | the photos waiting for a decision: the member, when it was sent and the private file to open with `createDownload` (recorded) |
| `decideOfficialPhoto({ officialId, decision, reason? })` | `POST /authority/official-photos/:officialId/decision` | B | an administrator (`can.manageAccess`), never for their own photo | yes | 200; session official; body `decision`, `reason`; `X-Oversight-Request`, `Idempotency-Key`; service identity | approves or refuses the waiting photo. Their own photo `permission_denied` reason `own_photo`; nothing waiting `failed_precondition` reason `nothing_waiting`; a refusal needs a `reason` of 10 to 300 characters |
| `getReachOptions()` | `GET /authority/reach-options` | B | `can.manageAccess` or `can.manageSettings` | no | 200; session official; service identity | what a reach can be made of, for the invite sheet, the edit sheet and the sign-in groups: the `kinds` the caller may give (`all` only to a caller who has the whole authority), the offices and areas inside the caller's own reach (ids with their own names, level, parent and covering office, academies per office), the named sports, and the most a selection may hold. Never a person; the wire's reach stays `AuthorityReach`, `reachWireOf` / `reachSelectionOf` turn a selection into it and back |
| `resendInvitation({ officialId })` | `POST /authority/invitations/:officialId/resend` | B | `can.manageAccess` | yes | 200; session official; `X-Oversight-Request`, `Idempotency-Key`; service identity | sends an invitation's message again and answers the row with its new delivery. `not_found` for an id that is not on the list; `failed_precondition` reason `not_an_invitation` for a member who has accepted; `resource_exhausted` (429, with `Retry-After`) reason `resend_too_soon` when the last message went less than ten minutes ago. Audited |
| `inviteOfficial({ email, role, admin, reach, extraRoles })` | `POST /authority/invitations` | B | `can.manageAccess` | yes | 201; session official; body `email`, `role`, `admin`, `reach`, `extraRoles`; `X-Oversight-Request`, `Idempotency-Key`; service identity | email, role, `admin` (only an administrator may make one), `reach` (`allReach`, `officeIds`, `areaIds`, `sports`: the whole authority, offices, areas or sports, only what `getReachOptions` offers the caller), extra roles. Goes to the approver first (`waiting_approval`). `invalid_argument` (fields `email`, `role`, `reach`, `admin`): only the authority's own domains; `failed_precondition` reason `already_invited` |
| `updateOfficial({ officialId, role?, admin?, reach?, suspended?, revision? })` | `PATCH /authority/members/:officialId` | B | an administrator with `can.manageAccess` | yes | 200; session official; body `role`, `admin`, `reach`, `suspended`, `revision`; `X-Oversight-Request`, `Idempotency-Key`, `If-Match`; service identity | changes a member's role, administration, reach or suspension (`PATCH /authority/members/:userId` of the sign-in session; the path name is the input's `officialId`). Only an administrator; single sign-on, SCIM and a sync never do. `failed_precondition` reason `own_account` (your own administration, role or suspension), `last_holder` (the last administrator), `nothing_to_change`; `invalid_argument` (fields `role`, `reach`); `aborted` reason `stale_revision` (the member changed since the read the `revision` came from). Audited |
| `remindOfficial({ officialId })` | `POST /oversight/access/officials/:officialId/reminders` | B | `can.manageAccess` | yes | 200; session official; `X-Oversight-Request`, `Idempotency-Key` | reminds an official with no second factor; one a day. `failed_precondition` reason `not_blocked` or `already_reminded`; unknown id `not_found` |
| `removeOfficial({ officialId })` | `DELETE /authority/members/:officialId` | B | `can.manageAccess` | yes | 200; session official; `X-Oversight-Request`, `Idempotency-Key`; service identity | withdraws an invitation, or sends a removal for approval (the person keeps access until it is approved). `failed_precondition` reason `last_holder` (the only head of licensing, chairman or safeguarding lead), `own_account`, `already_waiting` |
| `getApprovals()` | `GET /oversight/access/approvals` | B | `can.viewAccess` | no | 200; session official | the six chains (warning, fine up to and over the threshold, measure, suspension or revocation, publishing a pack) with their steps and how many different people each needs; people with more than one role; recent approvals **cut to reach**; covering and delegations; what the caller may delegate (`null` unless they hold the approver role) |
| `listApprovalChains()` | `GET /oversight/access/chains` | B | `settings` section, `viewAccess` | no | 200; session official | the approval chains the authority added beside the six built-in ones (board CcApprovalChain, Add a chain), newest first: `name` (the official's own words), `steps`, `differentPeople` (one per step: the same person never fills two steps), who added it and when; `options` (the roles a step can be, 2 to 6 steps, name limit, chain limit); `can.add` is `manageAccess`; `options.governs` lists the actions a chain can govern (section 9). The built-in chains stay in `getApprovals().chains` |
| `addApprovalChain({ name, steps, governs? })` | `POST /oversight/access/chains` | B | `can.manageAccess` | yes | 201; session official; body `name`, `steps`, `governs`; `X-Oversight-Request`, `Idempotency-Key` | adds a chain and answers it; a line of the audit log (`added_approval_chain`). `invalid_argument` (fields `name`, `steps`) for a name under 3 or over 60 characters, fewer than 2 or more than 6 steps, a step that is no one's or a `governs` the options do not list; `failed_precondition` `already_added` for a name already used, `too_many` past six chains, `already_governed` when another added chain governs the same action. A chain with a `governs` governs that action once governing is on (section 9); without one it governs nothing |
| `listApprovalRules()` | `GET /oversight/access/approval-rules` | B | `settings` section, `viewAccess` | no | 200; session official | which action which chain governs: one rule per governed action with its id, the action (`issue_case_step` by ladder step, `close_case`, `approve_request`, `change_standard`, `publish_pack`) and the `governs` key, the source (a built-in chain or an added one), who proposes, who decides and in which order, `differentPeople`, the fine threshold, and whether it is held now (`governed`); `enforced`, `expiresAfterDays` (7). An added chain for an action replaces the built-in chain of it |
| `listApprovals({ scope?, state?, subjectKind?, subjectId?, cursor?, limit? })` | `GET /oversight/approvals` | B | signed-in official | no | 200; session official; query `scope`, `state`, `subjectKind`, `subjectId`, `cursor`, `limit` | cursor page of approvals newest first. `scope` `mine` (default: waiting for the caller's decision now: the inbox), `requested` (asked by the caller) or `all` (needs `viewAccess`, `permission_denied` otherwise); `state` filters `pending`, `approved`, `declined`, `withdrawn`, `expired`; `subjectKind` (`case`, `request`, `standard`, `pack`) and `subjectId` together keep only the approvals about one record (`invalid_argument` for one without the other, or an unknown kind); `counts { mine, requested, pending, states }` (`states` is every state's number in the chosen scope and subject, whatever `state` narrows the list to). Only approvals the caller asked, may decide or (with `viewAccess`) may see are ever listed |
| `listMyApprovals({ cursor?, limit? })` | `GET /oversight/mobile/approvals` | B | signed-in official | no | 200; session official; query `cursor`, `limit` | cursor page of the approvals waiting for the caller's decision now, soonest to expire first (the phone's inbox; `listApprovals` answers newest first with the tabs' counts). The same approvals as `listApprovals` scope `mine`; `invalid_argument` for a `limit` outside 1 to 100 or a cursor that is not ours |
| `getApproval({ approvalId })` | `GET /oversight/approvals/:approvalId` | B | the same | no | 200; session official | one `PendingAction`: action, rule, subject (case, request, standard or pack), `summary` key, who asked and when, the requester's note, the steps (role, named approver, state, who decided and when, reason, `current`), state, `expiresAt`, `closedAt`, `application`, `revision`, `can { decide, withdraw }`. `not_found` for one the caller may not see |
| `decideApproval({ approvalId, decision, reason?, revision? })` | `POST /oversight/approvals/:approvalId/decision` | B | the current step's approver | yes, step-up `approval` | 200; session official; body `decision`, `reason`, `revision`; `X-Oversight-Request`, `Idempotency-Key`, `If-Match` | `approve` or `decline` the current step (section 9.3). Asks a step-up (`approval`). `If-Match` carries `revision`. `permission_denied` `not_your_step`; `failed_precondition` `same_approver`, `approval_closed`, `approval_expired`; `invalid_argument` (`reason`: 20 to 500 characters to decline, up to 500 to approve, never a person); `aborted` `stale_revision`. The last approval applies the original action once. Audited |
| `withdrawApproval({ approvalId, reason?, revision? })` | `POST /oversight/approvals/:approvalId/withdrawal` | B | the official who asked | yes | 200; session official; body `reason`, `revision`; `X-Oversight-Request`, `Idempotency-Key`, `If-Match` | takes the request back while it is pending; nothing is applied. `permission_denied` `not_requester`; `failed_precondition` `approval_closed`, `approval_expired`; `aborted` `stale_revision`. Audited |
| `delegateApprovals({ toOfficialId, scopes, starts, ends, reason })` | `POST /oversight/access/delegations` | B | `can.delegateApprovals` and the approver role | yes | 200; session official; body `toOfficialId`, `scopes`, `starts`, `ends`, `reason`; `X-Oversight-Request`, `Idempotency-Key` | to another approver, scopes (`fine_small`, `warning`, `measure`), from, to, reason. `failed_precondition` reason `not_an_approver`, `own_account`, `scope_not_allowed` (already theirs, or a suspension: never delegated), `too_long` (30 days at most); `invalid_argument` per field |
<!-- gen:routes:end -->

**One place for the second-approver rules.** The chains are read from the same rule the cases
enforce when a step is issued (`secondApproverFor` of the authority) and the rule the requests
enforce (never the person who asked). The backend keeps one table of chains per authority and
both services read it; a delegation changes who may fill a step, never how many people it needs.

### AUDIT (`VITE_OVERSIGHT_DATA_AUDIT`)

The authority's audit log and the internal auditor's workspace (boards CcAudit and CcAuditor).
Read only: no call edits or deletes a line. A masked value is stored and sent masked, for every
role. A line about safeguarding carries `academy: hidden` and no reference. No line names a child.

<!-- gen:routes:start audit -->
| Method | Route | Level | Who | Write | Wire | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| `listAuditEntries({ q?, kind?, officialId?, academyId?, from?, to?, cursor?, limit? })` | `GET /oversight/audit/entries` | B | `can.viewAudit` (chairman, auditor) | no | 200; session official; query `q`, `kind`, `officialId`, `academyId`, `from`, `to`, `cursor`, `limit` | newest first, paged; each line: its own reference, instant, actor (an official with role, an adult of an academy, or the system), kind, what and detail as `TextRef`s, the academy (`one` / `all` / `hidden`), a reference already masked, `changes` (field, before, after) on a settings line, the sign-in method key. Lines about an academy outside reach are left out. A filter by an official or academy that is not in the options answers `not_found` |
| `getAuditOptions()` | `GET /oversight/audit/options` | B | `can.viewAudit` | no | 200; session official | officials, academies the lines name inside reach, kinds, the days the log holds; the auditor's access (who, granted and approved by, window, reads so far, ended) for whoever granted or approved it, `null` for everyone else and for the auditor; `can.export`, `can.manageAccess` |
| `recordAuditExport({ from, to, format, reason })` | `POST /oversight/audit/exports` | B | `can.viewAudit` | yes, step-up `export_sensitive` | 201; session official; body `from`, `to`, `format`, `reason`; `X-Oversight-Request`, `Idempotency-Key` | records the export and answers its line (`EXP-…`); the file keeps masked values masked. `invalid_argument` (fields `from`, `to`, `reason`) |
| `setAuditAccessEnd({ until? })` | `PUT /oversight/audit/access/end` | B | who granted or approved the access | yes | 200; session official; body `until`; `X-Oversight-Request`, `Idempotency-Key` | changes the last day, or ends the access now when `until` is absent. `permission_denied` for anyone else; `invalid_argument` for a past day; `failed_precondition` reason `already_ended` |
| `getAuditWorkspace()` | `GET /oversight/audit/workspace` | B | `audit` section (the auditor) | no | 200; session official | the access (granted by, approved by, why, window, day n of m), what is and is not in it, the auditor's reads of today, the sample of enforcement cases with the result of each check, the working papers. `permission_denied` once the access ended |
| `addAuditNote({ text, result })` | `POST /oversight/audit/workspace/notes` | B | the auditor | yes | 201; session official; body `text`, `result`; `X-Oversight-Request`, `Idempotency-Key` | a note of 3 to 500 characters in the working papers; seen by the auditor only until shared |
| `shareAuditPapers()` | `POST /oversight/audit/workspace/share` | B | the auditor | yes | 200; session official; `X-Oversight-Request`, `Idempotency-Key` | shares the working papers with whoever granted the access; a line of the log |
<!-- gen:routes:end -->

The auditor role: sections `audit`, `inspections`, `cases`, `reports` and `settings` with every
write capability false, `can.viewAccess` and `can.viewAudit`. The window is enforced by the
server: after its last day (or once ended) every call answers `permission_denied`.

### SETTINGS (`VITE_OVERSIGHT_DATA_SETTINGS`)

Sign-in and the directory, the brand, connections and the map's own boundaries (boards
CcSsoSetup, CcBrandSetup, CcConnections, CcGisImport). A secret is never part of an answer: a
token is its last four characters and its dates, a certificate its subject and the end of its
fingerprint. Every write is a line of the audit log.

<!-- gen:routes:start settings -->
| Method | Route | Level | Who | Write | Wire | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| `getSignInSettings()` | `GET /oversight/settings/sign-in` | B | `can.manageSettings` | no | 200; session official | the five set-up steps with their state (done / to finish / current / upcoming), the connection (provider, protocol, metadata link and when it was read, their entity id and sign-in address), what the authority's IT team needs from us, the signing certificate (subject, fingerprint ending, validity, days left, whether the next one is in the metadata), attribute mapping with the last test's masked values, the last test, the policy, covered domains, outside reviewers, directory groups mapped to roles and reach, provisioning (last sync, joiners and leavers, address, token ending), break-glass accounts, recent changes |
| `saveSignInPolicy({ methods, secondFactor, session, stepUp, invitations, sso, revision? })` | `PUT /authority/sign-in` | B | `can.manageSettings` | yes, step-up `security_setting` | 200; session official; body `methods`, `secondFactor`, `session`, `stepUp`, `invitations`, `sso`, `revision`; `X-Oversight-Request`, `Idempotency-Key`, `If-Match`; service tenancy | `methods` (`allowed`, `required`: `sso` and `passkey` only, never a password), `secondFactor` (never `off`), `session` (`idleMinutes`, `absoluteHours`), `stepUp` (`minutes`, `forRecords`), `invitations` (`emailDomains`, `expiresDays`, `whoMayInvite`), `sso` (`required`, `jit`). `invalid_argument` (a field name per setting). Asks for a step-up |
| `runSignInTest()` | `POST /authority/sso/test` | B | `can.manageSettings` | yes | 200; session official; `X-Oversight-Request`, `Idempotency-Key`; service identity | starts a test sign-in through the provider and answers its start address `{ startUrl }` (single use, withheld from the mutation cache); it signs no one in and changes nothing but its own record, and is audited. The browser comes back to the sign-in host with `#test=` and the result is `lastTest` of `GET /authority/sso`: typed `steps` (`reachable`, `certificate`, `attributes`, `groups`: shapes and counts, never a value; a step after the first that fails is not run) (section 10.3) |
| `getDirectoryConnection()` | `GET /authority/sso` | B | `can.manageSettings` | no | 200; session official; service identity | the connection as saved: protocol, label, the SAML provider's entity id, sign-in address and certificate by fingerprint ending, end date and days left (or the OIDC issuer and client id, the secret only as `clientSecretSet`), the service provider's entity id, ACS address and metadata address, the attribute map, `jit`, the group mapping with people counts, the domains with their DNS record while pending, and `lastTest` |
| `saveDirectoryConnection({ protocol, label, saml?, oidc?, attributeMap, jit, groupToRole, revision? })` | `PUT /authority/sso` | B | `can.manageSettings` | yes, step-up `security_setting` | 200; session official; body `protocol`, `label`, `saml`, `oidc`, `attributeMap`, `jit`, `groupToRole`, `revision`; `X-Oversight-Request`, `Idempotency-Key`, `If-Match`; service identity | `protocol`, `label`, `saml` (`entityId`, `signInUrl`, `certificate`: a public PEM, a private key is refused) or `oidc` (`issuer`, `clientId`, `clientSecret`: write-only, never read back), `attributeMap` (`email`, `name`, `groups`: never an identity number, phone or photo), `jit`, `groupToRole` (`group`, `role`, `reach`: a role and a reach, never administration). `aborted` `stale_revision`. Audited (`saved_directory_connection`). Asks for a step-up |
| `setProvisioning({ enabled })` | `POST /authority/sso/scim` | B | `can.manageSettings` | yes, step-up `security_setting` | 200; session official; body `enabled`; `X-Oversight-Request`, `Idempotency-Key`; service identity | switches SCIM 2.0 (`/scim/v2`) on or off. Switching on answers the bearer token **once** (`token`, withheld from the mutation cache; the settings keep its last four characters); switching on again rotates it. SCIM never makes an administrator and never changes one. Audited. Asks for a step-up |
| `changeDirectoryDomain({ action, domain })` | `POST /authority/sso/domains` | B | `can.manageSettings` | yes, step-up `security_setting` | 200; session official; body `action`, `domain`; `X-Oversight-Request`, `Idempotency-Key`; service identity | `action` `add` (pending, with the DNS TXT record to create), `verify` (looks for the record) or `remove`; answers the connection. `failed_precondition` reasons `domain_taken` (one domain belongs to one connection), `record_not_found`; `not_found` for a domain that is not on the list. Audited. Asks for a step-up |
| `getProvisioningStatus()` | `GET /authority/sso/scim` | B | `can.manageSettings` | no | 200; session official; service identity | SCIM on or off, the last sync's counts (`joiners`, `leavers`, `changed`, `errors`, `skipped`: what the provider asked and Oversight refused), the errors as references, and the poll hint while a sync runs |
| `runProvisioningSync()` | `POST /oversight/settings/directory/provisioning/syncs` | B | `can.manageSettings` | yes | 202; session official; `X-Oversight-Request`, `Idempotency-Key`; async (poll); deprecated; demo only | demo stand-in for the provider pushing its changes (SCIM): starts a sync; finishes by the server's clock. What it pushes goes through the rules: an administrator is never changed and a suspension never lifted (`last.skipped`). `failed_precondition` `already_running`. Audited (`ran_provisioning_sync`) |
| `getBrandSettings()` | `GET /oversight/settings/brand` | A | `can.manageSettings` | no | 200; session official | what is published (`null` while none is), the draft, how many fields differ, the allowed heading faces, the authority's own address with its set-up steps and DNS records, the email sender, versions, how many officials a publish reaches, `can.edit` / `can.publish` |
| `saveBrandDraft({ colour, headingFont, markInitials, logo?, letterhead, onRegister, onPortal, revision? })` | `PUT /oversight/settings/brand/draft` | A | `can.manageSettings` | yes | 200; session official; body `colour`, `headingFont`, `markInitials`, `logo`, `letterhead`, `onRegister`, `onPortal`, `revision`; `X-Oversight-Request`, `Idempotency-Key`, `If-Match` | colour (`#rrggbb`), heading face, one to three initials, `logo` (optional, by version `light`, `dark`, `tab`: each file's name and size, an SVG or a PNG of at most 2 MB; the image itself is never sent or kept, so the initials stand in wherever the editor has no file to draw), the two letterhead lines, use on the register and the portal. The logo files count as one change. Nothing changes for anyone. `invalid_argument` per field (`logo.light`, `logo.dark`, `logo.tab`) |
| `publishBrand({ revision? })` | `POST /oversight/settings/brand/publish` | A | `can.manageSettings` | yes | 200; session official; body `revision`; `X-Oversight-Request`, `Idempotency-Key`, `If-Match` | the draft becomes the authority's brand: `getSession().authority.brand` carries it from the next answer. `failed_precondition` reason `nothing_to_publish` |
| `discardBrandDraft()` | `DELETE /oversight/settings/brand/draft` | A | `can.manageSettings` | yes | 200; session official; `X-Oversight-Request`, `Idempotency-Key` | back to what is published |
| `checkBrandAddress()` | `POST /oversight/settings/brand/address/check` | A | `can.manageSettings` | yes | 200; session official; `X-Oversight-Request`, `Idempotency-Key` | looks for the address's DNS records again |
| `getConnections()` | `GET /oversight/settings/connections` | B | `can.manageSettings` | no | 200; session official | one card per other system: its own name and purpose (the authority's words), status (connected / failed / not connected), the last thing that happened on a date, the day figures are from after a failed check, an academy late on the import link **only inside reach** |
| `listCustomConnections()` | `GET /oversight/settings/connections/added` | B | `can.manageSettings` | no | 200; session official | the connections the authority added beside the built-in cards (board CcConnections, Add a connection), newest first: `name`, `purpose`, `mode` (`check`, `counts`, `file`), `status` always `not_connected` (asking is not connecting: the other system has not answered, nothing is called), the day it was asked and by whom; `options`; `can.add` |
| `addConnection({ name, purpose, mode })` | `POST /oversight/settings/connections/added` | B | `can.manageSettings` | yes | 201; session official; body `name`, `purpose`, `mode`; `X-Oversight-Request`, `Idempotency-Key` | adds a connection and asks the other system to connect; a line of the audit log (`added_connection`). `invalid_argument` (fields `name`, `purpose`, `mode`); `failed_precondition` `already_added` for a name already used, `too_many` past six |
| `testConnection({ id })` | `POST /oversight/settings/connections/added/:id/tests` | B | `can.manageSettings` | yes | 200; session official; `X-Oversight-Request`, `Idempotency-Key` | checks an added connection now: `testing`, then its result by the server's clock (section 10.4). `failed_precondition` `not_answered`, `already_testing`, `not_connected`. Audited (`tested_connection`) |
| `reconnectConnection({ id })` | `POST /oversight/settings/connections/added/:id/reconnections` | B | `can.manageSettings` | yes | 200; session official; `X-Oversight-Request`, `Idempotency-Key` | asks the other system to renew an `expired` connection: `asked` again until it answers by the server's clock (section 10.4). `failed_precondition` `not_expired` for any other state. Audited (`reconnected_connection`) |
| `disconnectConnection({ id })` | `DELETE /oversight/settings/connections/added/:id` | B | `can.manageSettings` | yes | 200; session official; `X-Oversight-Request`, `Idempotency-Key` | disconnects and forgets an added connection in any state (nothing is called on the other system; what it sent stays in the audit log); frees a place under the limit. `not_found` for an id that is not an added connection. Audited (`disconnected_connection`) |
| `listApiKeys()` | `GET /oversight/settings/api-keys` | B | `can.manageSettings` | no | 200; session official | the authority's keys, newest first: name, scopes, `state` (`active`, `revoked`, `expired`), `prefix`, created, expires, **last used**, revoked; never a secret or a hash (section 10.2) |
| `createApiKey({ name, scopes, expiresAt? })` | `POST /oversight/settings/api-keys` | B | `can.manageSettings` | yes | 201; session official; body `name`, `scopes`, `expiresAt`; `X-Oversight-Request`, `Idempotency-Key` | scopes `import_reports`, `map_exchange`. **The secret is in this answer once**, never in a read. `invalid_argument` (`name`, `scopes`, `expiresAt`; `person_in_text`); `failed_precondition` `too_many_keys`. Audited (`created_api_key`) |
| `revokeApiKey({ id })` | `DELETE /oversight/settings/api-keys/:id` | B | `can.manageSettings` | yes | 200; session official; `X-Oversight-Request`, `Idempotency-Key` | ends a key now, for good; a request with it meets `key_revoked`. Audited (`revoked_api_key`) |
| `rotateApiKey({ id })` | `POST /oversight/settings/api-keys/:id/rotations` | B | `can.manageSettings` | yes | 200; session official; `X-Oversight-Request`, `Idempotency-Key` | a new key (secret once) with the same name and scopes; the old key runs 30 days more, then `key_expired`. `failed_precondition` `key_not_active`. Audited (`rotated_api_key`) |
| `getConnection({ id })` | `GET /oversight/settings/connections/:id` | B | `can.manageSettings` | no | 200; session official | when and by whom it was connected, the agreement's reference and end, the nightly time, the last checks (academies checked, valid / lapsed, or no answer and the retry), academies inside reach that need a look. Unknown id `not_found` |
| `retryConnection({ id })` | `POST /oversight/settings/connections/:id/checks` | B | `can.manageSettings` | yes | 200; session official; `X-Oversight-Request`, `Idempotency-Key` | runs the check again now. `failed_precondition` reason `not_connected` |
| `askToConnect({ id })` | `POST /oversight/settings/connections/:id/requests` | B | `can.manageSettings` | yes | 200; session official; `X-Oversight-Request`, `Idempotency-Key` | asks for a connection that does not exist yet. `failed_precondition` reason `already_connected` |
| `getBoundaries()` | `GET /oversight/settings/boundaries` | A | `can.manageSettings` | no | 200; session official | the authority's own boundary sets (file name, shapes, when, by whom), the limits (megabytes, shapes), a sample file's name |
| `inspectBoundaryFile({ fileName, sizeBytes, fileId? })` | `POST /oversight/settings/boundaries/inspect` | A | `can.manageSettings` | yes | 200; session official; body `fileName`, `sizeBytes`, `fileId`; `X-Oversight-Request`, `Idempotency-Key` | reads a file and says in words what it holds: status (`ready`, `needs_you`, `rejected` with why), the parts found, shapes, problems (projection missing, shapes outside the jurisdiction, shapes that cross themselves), projections offered, name columns, how many shapes an import would bring in. Stores nothing **Deprecated** for an uploaded file: `startBoundaryImport` supersedes it (section 10.4); it still answers the name-and-size path |
| `importBoundaries({ fileName, sizeBytes, fileId?, projection?, nameColumn, repair })` | `POST /oversight/settings/boundaries` | A | `can.manageSettings` | yes | 201; session official; body `fileName`, `sizeBytes`, `fileId`, `projection`, `nameColumn`, `repair`; `X-Oversight-Request`, `Idempotency-Key` | the projection when the file does not say it, the name column, whether to repair. `failed_precondition` reason `projection_needed` or `file_rejected`; `invalid_argument` (field `nameColumn`) **Deprecated** for an uploaded file: `applyBoundaryImport` supersedes it (section 10.4) |
| `removeBoundaries({ id })` | `DELETE /oversight/settings/boundaries/:id` | A | `can.manageSettings` | yes | 200; session official; `X-Oversight-Request`, `Idempotency-Key` | unknown id `not_found` |
| `startBoundaryImport({ fileId })` | `POST /oversight/settings/boundaries/imports` | A | `can.manageSettings` | yes | 202; session official; body `fileId`; `X-Oversight-Request`, `Idempotency-Key`; async (poll) | the server reads an uploaded `boundary_import` file: a job that is `reading`, then `ready`, `needs_you` (findings) or `failed` (section 10.4) |
| `getBoundaryImport({ importId })` | `GET /oversight/settings/boundaries/imports/:importId` | A | `can.manageSettings` | no | 200; session official | the job: status, `revision`, shapes, `importable` (as is and repaired), findings by shape (`invalid_geometry`, `overlap`, `outside_jurisdiction`, `name_collision`), whether a projection is needed, the options; `retryAfterSeconds` while reading |
| `applyBoundaryImport({ importId, nameColumn, projection?, repair, revision? })` | `POST /oversight/settings/boundaries/imports/:importId/apply` | A | `can.manageSettings` | yes | 200; session official; body `nameColumn`, `projection`, `repair`, `revision`; `X-Oversight-Request`, `Idempotency-Key`, `If-Match` | imports what the findings allow; answers the `BoundarySet`. `failed_precondition` `still_reading`, `file_failed`, `already_applied`, `already_discarded`, `projection_needed`; `aborted` `stale_revision`. Audited (`applied_boundary_import`) |
| `discardBoundaryImport({ importId })` | `DELETE /oversight/settings/boundaries/imports/:importId` | A | `can.manageSettings` | yes | 200; session official; `X-Oversight-Request`, `Idempotency-Key` | throws the job away; the file stays and may be deleted. Audited (`discarded_boundary_import`) |
| `getPlanningZones()` | `GET /oversight/settings/boundaries/zones` | A | `map` section, or `can.manageSettings` | no | 200; session official | the imported outlines **inside the caller's reach**, for the map's "Planning zones" layer: id, name, a closed polygon. Places, never a person |
<!-- gen:routes:end -->

### ALERTS (`VITE_OVERSIGHT_DATA_ALERTS`)

Board CcAlerts. The signals the nightly run and the live counters raise, as a list an official works
through. "Inspection priority", the page's third tab, is `getRiskList` of INSPECTIONS.

<!-- gen:routes:start alerts -->
| Method | Route | Level | Who | Write | Wire | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| `listAlerts({ tab?, level?, signal?, scope?, assignee?, search?, cursor?, limit? })` | `GET /oversight/alerts` | C | `alerts` section | no | 200; session official; query `tab`, `level`, `signal`, `scope`, `assignee`, `search`, `cursor`, `limit` | open (default), `mine` or `dismissed`; serious first, pinned first, then newest; `counts { open, serious, mine, dismissed }` for the caller's reach (the tabs and the head), `assignees` (officials with `can.manageAlerts` who share the caller's reach), `signals` present, `workedOutAt`. A safeguarding alert is a row with `restricted`, no academy, no place, nothing to open, for anyone but the safeguarding role; a search never matches its academy. Each row carries its own `can { acknowledge, assign, dismiss }`. `not_found` for a scope outside reach |
| `getAlertRules()` | `GET /oversight/alerts/rules` | C | `alerts` section | no | 200; session official | the rules behind the alerts (board CcAlerts, the Alert rules button): one row per signal in the order serious first, with the levels it raises at, the rule as a catalogue sentence (`alertRule`; the ratio rule carries its tolerance), `cadence` (`nightly` or `live`), the standard and pack version it follows, how many alerts of it are open in the caller's view (the same count the list's tabs make) and `restrictedTo: safeguarding_lead` for the safeguarding signal; also what each rule is set to: `ruleId`, `revision`, `enabled`, the `threshold` (`unit`, `value`, `min`, `max`, `step`, `default`; absent for an event such as a complaint or a weather alert), `audience` (roles), `locked { statutory, audience }` and who last changed it; `audienceOptions` (roles with the alerts section and an official in the caller's reach), `can.edit`, `nightlyAt`, `workedOutAt`. Counts only. `permission_denied` without the section |
| `saveAlertRule({ ruleId, threshold?, enabled, audience, revision? })` | `PUT /oversight/alerts/rules/:ruleId` | C | `can.edit` (`manageSettings`) | yes | 200; session official; body `threshold`, `enabled`, `audience`, `revision`; `X-Oversight-Request`, `Idempotency-Key`, `If-Match` | edits one rule; rules are never created or deleted (the board draws a button and no editor). `threshold` is required for a rule that has one and refused for one that has none (whole number in `min`..`max` on the step); `audience` has at least one role while the rule is on and only roles of `audienceOptions`. `failed_precondition` `statutory_rule` (switching off a rule the law keeps on: the safeguarding and unlicensed-operator signals), `audience_fixed` (the safeguarding rule's audience is the safeguarding lead); `aborted` `stale_revision`; `not_found` for a rule the caller may not see. A change that changes nothing writes nothing. A saved change counts from the next nightly run; no open alert is closed or re-levelled. Audited: one settings line (`changed_alert_rule`) with the fields before and after |
| `previewAlertRule({ ruleId, threshold })` | `GET /oversight/alerts/rules/:ruleId/preview` | C | `can.edit` | no | 200; session official; query `threshold` | what the threshold would have raised in the last 30 days, banded like a safety count (`none`, `under` the authority's floor, `atLeast` it; never an exact count): `current`, `proposed`, `change` (`more`, `fewer`, `same`), `effectiveFrom: next_run`. `failed_precondition` `no_threshold` for a rule that has none; `invalid_argument` (`threshold`) outside the range |
| `acknowledgeAlert({ alertId })` | `POST /oversight/alerts/:alertId/acknowledge` | C | `can.manageAlerts` | yes | 200; session official; `X-Oversight-Request`, `Idempotency-Key` | marks it seen; it stays open. `not_found` outside reach or restricted; `failed_precondition` `already_dismissed`. Writes an audit line |
| `assignAlert({ alertId, officialId })` | `POST /oversight/alerts/:alertId/assign` | C | `can.manageAlerts` | yes | 200; session official; body `officialId`; `X-Oversight-Request`, `Idempotency-Key` | `failed_precondition` `assignee_out_of_reach` or `assignee_not_lead` (a safeguarding alert goes only to the safeguarding lead). Writes an audit line |
| `dismissAlert({ alertId, reason, note, ifReturns })` | `POST /oversight/alerts/:alertId/dismiss` | C | `can.manageAlerts` | yes | 200; session official; body `reason`, `note`, `ifReturns`; `X-Oversight-Request`, `Idempotency-Key` | `invalid_argument` with the field (`note` under 20 characters, an unknown `reason` or `ifReturns`); the academy never sees a dismissed alert; the audit line names the official and the reason key, never the note. `failed_precondition` `already_dismissed` |
<!-- gen:routes:end -->

The alert drawer is `getEntity({ kind: "alert" })`: `number`, `assignedTo`, `acknowledged`, `dismissed`, and a `detail`
with the rule, the figures of the signal (sessions and adults, never children), the sessions' age bands, six weeks of
history and the story.

### ONBOARDING (`VITE_OVERSIGHT_DATA_ONBOARDING`)

How an authority comes in (boards CcSignIn, CcBetaAccess, CcBetaRequest, CcPilotSetup,
CcPilotInvite, CcPricing): the beta gate and the request form, accepting an invitation, signing
in with an e-mail address, the pilot set-up in six steps, and the plan with its quote. Money is
integer minor units of the profile's currency; the national identity scheme, the hosting cell and
the fees are the authority's own words and numbers. Nothing here is about a child: academies are
named and their athletes are a `Count` the server cuts.

<!-- gen:routes:start onboarding -->
| Method | Route | Level | Who | Write | Wire | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| `getBetaAccess()` | `GET /oversight/beta` | A | public | no | 200; session none | `gate` (`off` / `locked` / `open`), the two hosts, the invitation code with its middle hidden and its end date, the sample academies the demo holds, the officials the demo can be opened as, the data region and the identity scheme. A real server has no demo host: `gate` is `off` |
| `redeemBetaCode({ code, officialId })` | `POST /oversight/beta/codes` | A | public | yes | 204; session none; body `code`, `officialId`; `X-Oversight-Request`, `Idempotency-Key` | opens the demo and signs the chosen official in. `permission_denied` reason `code_invalid` (wrong or ended); `invalid_argument` (field `officialId`) |
| `requestBetaAccess({ name, role, email, authority, academies, interests })` | `POST /oversight/beta/requests` | A | public | yes | 201; session none; body `name`, `role`, `email`, `authority`, `academies`, `interests`; `X-Oversight-Request`, `Idempotency-Key` | name, role, work e-mail, authority, how many academies (`250`, `1000`, `5000`, `20000`) and what they want to see. `invalid_argument` with a detail per field. The reply carries a reference (`OA-2026-0019`), the day Academorix answers by and `sent: false` while the demo is the server |
| `getBetaInvitation()` | `GET /oversight/beta/invitation` | A | public (the link carries the token) | no | 200; session none | who invited, the invited address, role and reach, when it was sent and when it ends, its status |
| `answerBetaInvitation({ accept })` | `POST /oversight/beta/invitation` | A | public | yes | 200; session none; body `accept`; `X-Oversight-Request`, `Idempotency-Key` | accepting signs the invited official in; declining keeps the invitation as declined. `failed_precondition` reason `ended` or `already_answered` |
| `getSignInHelp()` | `GET /oversight/sign-in/help` | A | public | no | 200; session none | the authority's own e-mail domains, the owners' identity scheme and whether passkeys are offered |
| `startEmailSignIn({ email, method })` | `POST /oversight/sign-in/email` | A | public | yes | 200; session none; body `email`, `method`; `X-Oversight-Request`, `Idempotency-Key`; service identity; provider side (not mapped by the HTTP adapter) | `directory` or `passkey`. Answers `signed_in`, `no_role` (the directory knows the account, no Oversight group holds it: the administrators to ask) or `expired` (the directory's answer came too late: the reference to give the help desk). `invalid_argument` (field `email`, reason `not_directory`); `failed_precondition` reason `use_directory` for a passkey on an authority address; an uninvited passkey is `not_found`; `permission_denied` reason `beta_code_required` while the gate is locked |
| `askForAccess({ email })` | `POST /oversight/sign-in/access-requests` | A | public | yes | 204; session none; body `email`; `X-Oversight-Request`, `Idempotency-Key` | tells the administrators; they receive the name, e-mail and department from the directory and nothing else |
| `getPilotSetup()` | `GET /oversight/pilot` | B | `can.setUpOversight` | no | 200; session official | the six steps with their state (done / current / to finish / upcoming), when it was saved, hosting (the choice, the options with the dedicated cell's yearly fee, the cell and region words), officials (total, approved, scheme), the pack (the three starting points, pillars with weights, what it is modelled on, the checks before publishing), the academies of the pilot **inside reach** (athletes as a `Count`, how each reports, the link state, who accepted), the report's measures worked out every two weeks and who receives it |
| `savePilotStep({ step, done, next?, hosting?, pack? })` | `PUT /oversight/pilot/steps/:step` | B | `can.setUpOversight` | yes | 200; session official; body `done`, `next`, `hosting`, `pack`; `X-Oversight-Request`, `Idempotency-Key` | marks a step done or not, opens the next one, and carries the step's choice: hosting, the pack's starting point, pillar weights (they add up to 100: `invalid_argument` reason `weights_sum`). Saved as you go |
| `invitePilotAcademies({ academyIds })` | `POST /oversight/pilot/invitations` | B | `can.setUpOversight` | yes | 200; session official; body `academyIds`; `X-Oversight-Request`, `Idempotency-Key` | an academy outside reach, or not among the pilot's, is `not_found` |
| `getPlan()` | `GET /oversight/plan` | B | `can.managePlan` | no | 200; session official | the four bands by academies overseen (fee as minor units), the band the authority is in, hosting, the quote worked out by the server (annual fee, set-up, hosting, VAT, first year) with its reference, end date and who it is prepared for, the contract summary, whether a briefing was asked for, `can { accept, chooseHosting }` |
| `chooseHosting({ choice })` | `PUT /oversight/plan/hosting` | B | `can.managePlan` or `can.setUpOversight` | yes | 200; session official; body `choice`; `X-Oversight-Request`, `Idempotency-Key` | `shared` or `dedicated`; "own servers" is never offered. `failed_precondition` reason `quote_accepted` |
| `acceptQuote()` | `POST /oversight/plan/acceptance` | B | `can.managePlan` | yes | 200; session official; `X-Oversight-Request`, `Idempotency-Key` | `failed_precondition` reason `already_accepted` |
| `requestBriefing()` | `POST /oversight/plan/briefings` | B | `can.managePlan` | yes | 201; session official; `X-Oversight-Request`, `Idempotency-Key` | asks Academorix for a briefing; recorded with who and when |
<!-- gen:routes:end -->

Capabilities: `setUpOversight` (chairman, head of licensing) and `managePlan` (chairman).
The demo state `betaGate` (a `DemoShow`) switches the gate on: the app then shows the beta page
until `redeemBetaCode` is called, and `startSignIn` / `startEmailSignIn` refuse with
`beta_code_required`.

### ACADEMY RECORD (`VITE_OVERSIGHT_DATA_ACADEMY_RECORD`)

Boards CcAcademyLicence and CcAcademyShared: the academy page's Licence and documents, Facilities and Shared tabs.
The licence record, its renewals and the registry check date are part of `getAcademy` (ACADEMIES).

<!-- gen:routes:start academy_record -->
| Method | Route | Level | Who | Write | Wire | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| `getAcademyDocuments({ academyId, pillar?, show? })` | `GET /oversight/academies/:academyId/documents` | B | `academies` section | no | 200; session official; query `pillar`, `show` | the documents the academy sent, each with its kind, version, pillar, branch (or all), status (`approved`, `in_review`, `replaced`, `missing`), dates, who sent it and when, the authority that issued it, a note; `expiresInDays` only under 30; `counts { current, replaced }` over every document whatever the filter; `show` `current` leaves replaced versions out. No bytes and no address of a file. `not_found` outside reach |
| `openAcademyDocument({ academyId, documentId })` | `POST /oversight/academies/:academyId/documents/:documentId/open` | B | `academies` section | yes, step-up `named_record` | 200; session official; `X-Oversight-Request`, `Idempotency-Key` | the opening (`lastsSeconds` 300) with `fileId`, the stored file behind it, for `createDownload` to sign a link for the opener; the opening is kept in the academy's log and the authority's and shows in the Shared tab; writes an audit line. `failed_precondition` `not_sent` for a document the academy never sent |
| `checkLicenceRegistry({ academyId })` | `POST /oversight/academies/:academyId/licence/check` | A | `academies` section | yes | 200; session official; `X-Oversight-Request`, `Idempotency-Key` | asks the licence registry again; moves `licence.registryCheckedOn`. `failed_precondition` `no_licence_yet` for an applicant |
| `getAcademyFacilities({ academyId })` | `GET /oversight/academies/:academyId/facilities` | B | `academies` section | no | 200; session official | per branch: place, sports, what is there (`oversight.facility.<key>` with a count), athletes as a `Count`, premises approval (and for one in review who sent it and who has it), pool or apparatus checks, last and next visit (an unannounced visit still to come only for those who plan visits); `summary` |
| `getAcademyShared({ academyId })` | `GET /oversight/academies/:academyId/shared` | C | `academies` section | no | 200; session official | the link (linked: who accepted and when, the authority's legal basis, since, figures at 02:00, live every 5 minutes; or waiting: invited, reminded); the academy's requests (`null` without the requests section); the figures shared automatically (`total` 31, the rows that apply: every one a number of adults or sessions, or a `Count` / `Rate` / `BandedCount` already suppressed; a safety count exact only for the safeguarding role); the openings by officials (`total`, `since`, the latest four) and the documents sent (`total`, the latest three) |
| `remindAcademyLink({ academyId })` | `POST /oversight/academies/:academyId/shared/remind` | C | `can.planLicences` | yes | 200; session official; `X-Oversight-Request`, `Idempotency-Key` | the invitation again to an academy that has not accepted. `failed_precondition` `already_linked` or `already_reminded` (once a day) |
<!-- gen:routes:end -->

### ACADEMY SIDE (`VITE_OVERSIGHT_DATA_ACADEMYSIDE`)

Boards AcRequirements, AcWhatWeShare, AcInspectionVisit, AcFinding, AcRequest, AcBadge and
AcLinkAccept. In the real product these pages are the academy's own console, which Oversight does
not own: the academy's session names the academy and the person, and no request carries an
academy id, a role or a permission. The demo builds them as sample pages signed in as a sample
academy owner (`api.demo.listAcademyViewers` / `signInAsAcademy`: the demo's, not the contract).
The academy is an adult organisation: staff are named, athletes are a `Count` the server cuts before
they leave, and a child is only a reference (`ATH-•••• 2291`) inside a record the academy chose to
share. A sentence the server chooses is an `AcademyLine { key, params?, names? }` (a key of the
app's catalogue `oversight.academySide.line.<key>`, numbers and dates as params, adults' names
as `names`), never wording.

<!-- gen:routes:start academySide -->
| Method | Route | Level | Who | Write | Wire | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| `getAcademySide()` | `GET /academy/side` | B | the academy's owner or admin | no | 200; session portal | the academy and its branches, the person and `canManageMoney` (an admin has none), the authority's name and help line, the open count of each page, and the activity: what needs the academy (a visit to confirm, a requirement, a finding to answer, a request waiting, a link asked) and the updates |
| `getAcademyRequirements()` | `GET /academy/requirements` | B | owner, admin | no | 200; session portal | counts (all, needs you, in review, approved, coming) and the groups by who asked (the authority, a federation, the payment provider, Academorix safety, the law and its regulators), each with its rows (state, due, source, the line under the state, the action) and how many approved ones are not listed |
| `getAcademyRequirement({ requirementId })` | `GET /academy/requirements/:requirementId` | B | owner, admin | no | 200; session portal | what a send needs: for a document that renews, the copy the payment provider already holds (file, pages, cover in minor units, dates, activities, branches, what the authority checks) when the viewer may reuse it, else who can; for a rule that is coming, what changes and the grace days; what was sent. Unknown id `not_found` |
| `sendAcademyRequirement({ requirementId, source, fileName?, fileId? })` | `POST /academy/requirements/:requirementId/sends` | B | owner, admin | yes | 200; session portal; body `source`, `fileName`, `fileId`; `X-Oversight-Request`, `Idempotency-Key` | `reuse` needs the money permission (`permission_denied` reason `no_money_permission`; `failed_precondition` `nothing_to_reuse`); `upload` takes a file name chosen on the device (`invalid_argument` field `fileName` reason `file_type`). `failed_precondition` reason `not_asked`. The requirement moves to review |
| `getAuthorityLinks()` | `GET /academy/links` | B | owner, admin | no | 200; session portal | the authority's link and a federation's: state, who asked and who accepted, the legal basis in the authority's words (`null` where the academy chose it), whether the licence requires it, the scope, what crosses (levels A to D), the line to ask, and who may accept; how the owner confirms (passkey) |
| `acceptAuthorityLink({ linkId })` | `POST /academy/links/:linkId/acceptance` | B | owner | yes | 200; session portal; `X-Oversight-Request`, `Idempotency-Key` | `permission_denied` reason `owner_only`; `failed_precondition` reason `already_answered`; unknown id `not_found` |
| `declineAuthorityLink({ linkId })` | `POST /academy/links/:linkId/decline` | B | owner | yes | 200; session portal; `X-Oversight-Request`, `Idempotency-Key` | `failed_precondition` reason `link_required` for the link a licence requires |
| `getWhatWeShare({ linkId? })` | `GET /academy/shared` | B, C | owner, admin | no | 200; session portal; query `linkId` | for the link (default: the first linked): the figures shared automatically (counts about children already cut, with the time each was sent), the documents sent, the requests (who asked, who approved, who shared, until when, whether the families were told), the openings by the authority's officials with their reason, and software that reports for the academy. The authority sees the same lists |
| `stopSharing({ linkId })` | `POST /academy/links/:linkId/stop` | B | owner | yes | 200; session portal; `X-Oversight-Request`, `Idempotency-Key` | `failed_precondition` reason `link_required` (the licence requires the authority's link) or `not_linked` |
| `getAcademyVisits()` | `GET /academy/visits` | B | owner, admin | no | 200; session portal | the visits the academy knows of (an unannounced one only once the inspector is on site): number, branch, day, time, who told it and how long before, the inspector and office, who meets them, the checklist split by section (items on file and the academy's to show), tasks for the team, on the day what is being seen, a closure day the visit falls on with the days both are free, and how to check the visit is real |
| `getVisitInspectorPhoto({ visitId })` | `GET /academy/visits/:visitId/inspector-photo` | B | owner, admin of the visited academy | no | 200; session portal | the assigned inspector's name, the authority and the approved official photo as a link signed for this read (60 seconds; never a public URL), or `photo: null` while none is approved. Only for a visit of the caller's academy, from the visit notice (an unannounced one from the arrival) until the visit closes; anything else `not_found`. The page draws it at once and keeps nothing |
| `confirmVisit({ visitId })` | `POST /academy/visits/:visitId/confirmation` | B | owner, admin | yes | 200; session portal; `X-Oversight-Request`, `Idempotency-Key` | `failed_precondition` reason `not_confirmable` |
| `askToMoveVisit({ visitId, date })` | `POST /academy/visits/:visitId/move` | B | owner, admin | yes | 200; session portal; body `date`; `X-Oversight-Request`, `Idempotency-Key` | a day from the days both are free, or none; `failed_precondition` reason `already_asked`. The authority decides |
| `addVisitTask({ visitId, text, assigneeIndex })` | `POST /academy/visits/:visitId/tasks` | B | owner, admin | yes | 201; session portal; body `text`, `assigneeIndex`; `X-Oversight-Request`, `Idempotency-Key` | a task of 3 to 200 characters for a person of the team; ticking one off |
| `setVisitTask({ visitId, taskId, done, revision? })` | `PUT /academy/visits/:visitId/tasks/:taskId` | B | owner, admin | yes | 200; session portal; body `done`, `revision`; `X-Oversight-Request`, `Idempotency-Key`, `If-Match` | a task of 3 to 200 characters for a person of the team; ticking one off |
| `getAcademyFindings()` | `GET /academy/findings` | B | owner, admin | no | 200; session portal | the academy's corrective actions (needs a reply, overdue, reply sent, closed) with days left, and the last report as counts of items met, not met and not seen |
| `getAcademyFinding({ findingId })` | `GET /academy/findings/:findingId` | B | owner, admin | no | 200; session portal | what the inspector saw (a place, never a person), the reply window, the reply sent, the limit (1,000 characters). Another academy's finding is `not_found` |
| `replyToFinding({ findingId, text, files })` | `POST /academy/findings/:findingId/reply` | B | owner | yes | 200; session portal; body `text`, `files`; `X-Oversight-Request`, `Idempotency-Key` | words (1 to 1,000 characters) and the kind of each file. The officials' corrective action moves to `replied` with the words and attachments. `failed_precondition` reason `already_replied`; `invalid_argument` (fields `text`, `files`; reason `person_in_photo`) |
| `getAcademyRequests()` | `GET /academy/requests` | D (references only) | owner, admin | no | 200; session portal | the named record requests the authority asked and an approver approved (one the second official has not approved or declined is not the academy's to see): who asked, who approved, the scope and reason as the officials' requests carry them, the legal basis, the records the request names (and the ones it does not, which cannot be chosen) with a preview where the athletes are references |
| `getAcademyRequest({ requestId })` | `GET /academy/requests/:requestId` | D (references only) | owner, admin | no | 200; session portal | the named record requests the authority asked and an approver approved (one the second official has not approved or declined is not the academy's to see): who asked, who approved, the scope and reason as the officials' requests carry them, the legal basis, the records the request names (and the ones it does not, which cannot be chosen) with a preview where the athletes are references |
| `shareRequest({ requestId, recordIds })` | `POST /academy/requests/:requestId/share` | D | owner | yes | 200; session portal; body `recordIds`; `X-Oversight-Request`, `Idempotency-Key` | `recordIds` must be among the records the request names (`invalid_argument` reason `not_asked`); the officials' request becomes `shared` with the owner named. `failed_precondition` reason `not_waiting` when nothing waits for the academy |
| `refuseRequest({ requestId, reason })` | `POST /academy/requests/:requestId/refusal` | D | owner | yes | 200; session portal; body `reason`; `X-Oversight-Request`, `Idempotency-Key` | a reason of 20 to 500 characters (`invalid_argument` field `reason`) that the officials read; the request becomes `refused`. `failed_precondition` reason `not_waiting` when nothing waits for the academy |
| `askRequestQuestion({ requestId, question })` | `POST /academy/requests/:requestId/questions` | D | owner | yes | 201; session portal; body `question`; `X-Oversight-Request`, `Idempotency-Key` | the request keeps waiting. `failed_precondition` reason `not_waiting` when nothing waits for the academy |
| `withdrawRequestShare({ requestId })` | `POST /academy/requests/:requestId/withdrawal` | D | owner | yes | 200; session portal; `X-Oversight-Request`, `Idempotency-Key` | while it is readable; the officials' request ends |
| `getAcademyBadge()` | `GET /academy/website/badge` | A | owner, admin | no | 200; session portal | whether the badge shows now by the register's band and licence (the band word, never the score), why not, the choice of where it shows (footer, hero, about: `invalid_argument` field `places` when shown nowhere), the site's address, and after the badge came off, why and when |
| `saveAcademyBadge({ show, places, revision? })` | `PUT /academy/website/badge` | A | owner, admin | yes | 200; session portal; body `show`, `places`, `revision`; `X-Oversight-Request`, `Idempotency-Key`, `If-Match` | whether the badge shows now by the register's band and licence (the band word, never the score), why not, the choice of where it shows (footer, hero, about: `invalid_argument` field `places` when shown nowhere), the site's address, and after the badge came off, why and when |
<!-- gen:routes:end -->

### FILES (`VITE_OVERSIGHT_DATA_FILES`)

The upload protocol, the purposes and their limits are section 8.1; the routes are:

<!-- gen:routes:start files -->
| Method | Route | Level | Who | Write | Wire | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| `createUpload({ purpose, fileName, contentType, size, sha256, tags? })` | `POST /oversight/uploads` | B | the uploader's own session, by purpose (8.1) | yes | 201; session either; body `purpose`, `fileName`, `contentType`, `size`, `sha256`, `tags`; `X-Oversight-Request`, `Idempotency-Key` | answers `UploadTicket { uploadId, url, method: "PUT", headers, expiresAt, maxSize, resumeFrom? }`. Checks the declared metadata against the purpose's limits. Replays on its key; a new intent for the very same file (purpose, name, type, size, checksum) of the same person answers the same `uploadId` with `resumeFrom` |
| `completeUpload({ uploadId })` | `POST /oversight/uploads/:uploadId/complete` | B | the uploader's own session, by purpose (8.1) | yes | 200; session either; `X-Oversight-Request`, `Idempotency-Key` | verifies size and SHA-256, starts the scan, answers `FileRef { fileId, name, size, contentType, sha256, purpose, scanState, reason? }` (`scanState` `pending`, `clean` or `rejected`). A refused file is a success with `scanState: "rejected"` |
| `getFile({ fileId })` | `GET /oversight/files/:fileId` | B | the uploader's own session, by purpose (8.1) | no | 200; session either | the `FileRef` as it is now (poll while `pending`) |
| `createDownload({ fileId })` | `POST /oversight/files/:fileId/downloads` | B | the uploader's own session, by purpose (8.1) | yes | 200; session either; `X-Oversight-Request`, `Idempotency-Key` | signed `GET` URL, **5 minutes**, never a public URL; `failed_precondition` `not_clean` for a file that is pending or rejected |
| `createPreview({ fileId })` | `POST /oversight/files/:fileId/previews` | B | a signed-in official who may read the file; the brand's images only | yes | 200; session official; `X-Oversight-Request`, `Idempotency-Key` | signed `GET` URL to draw a brand image (`brand_logo_light`, `brand_logo_dark`, `brand_tab_icon`), **1 minute**, served inline, `nosniff`, an SVG with a sandboxing policy. **Not recorded as a download** and not in the audit log: a preview is the authority's own mark, public once the brand is published, and never leaves the page as a file (a document, a photo or an appeal has no preview: `failed_precondition` `not_previewable`, open it with `createDownload`, which is recorded). A POST so the link is withheld from the mutation cache like every signed link, never the query cache; `failed_precondition` `not_clean` while the file is pending or rejected |
| `deleteFile({ fileId })` | `DELETE /oversight/files/:fileId` | B | the uploader's own file | yes | 200; session either; `X-Oversight-Request`, `Idempotency-Key` | the uploader's own file; `failed_precondition` `file_in_use` while a record refers to it |
<!-- gen:routes:end -->

### EXPORTS (`VITE_OVERSIGHT_DATA_EXPORTS`)

Export jobs are section 8.2; the routes are:

<!-- gen:routes:start exports -->
| Method | Route | Level | Who | Write | Wire | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| `requestExport({ surface, format, filters?, columns?, language? })` | `POST /oversight/exports` | B, C | a signed-in official: the surface's section (8.2) | yes | 202; session official; body `surface`, `format`, `filters`, `columns`, `language`; `X-Oversight-Request`, `Idempotency-Key`; async (poll) | `surface` is one of `EXPORT_SURFACE_IDS` (`export_register`, `export_overview`, `export_overview_offices`, `export_overview_trend`, `export_national`, `export_compare`, `export_corrective`, `export_safeguarding`, `export_rulebook`, `export_roles`, `export_approvals`, `export_bands`, `export_contract`) or the id of a catalogue report. `format` is `csv`, `xlsx` or `pdf` among the ones the surface is made in (the surfaces: CSV and PDF; a report: its card's `formats`). `filters` keys are the surface's (`EXPORT_SURFACES[surface].filters`; the overview's three figures take `scope` and `period`, the officials export the list's own `state`, `source` and `q`) or, for a catalogue report, the ones `REPORT_EXPORT_FILTERS` lists (`scope` for the cases, participation and map reports: an office or an area inside reach, `not_found` outside it; any other key is `unknown_filter`), `columns` are picked from its `columns` in the order given. Answers `ExportJob { exportId, surface, format, state, reason?, requestedAt, suppression, file?, expiresAt?, etag, retryAfterSeconds? }`. Idempotent per intent, written to the exports log and the audit log (`kind: export`, `exported_report`). A `sensitive` surface (`export_safeguarding`, `export_roles`) answers 403 `permission_denied`, reason `reauth_required`, `details: [{ field: "purpose", message: "export_sensitive" }]` while the step-up is stale (the route's `stepUp` stays `null`: only these surfaces ask). `export_contract` is for whoever may read the plan, not only `can.exportReports` |
| `requestOpeningsExport({ linkId?, format })` | `POST /academy/shared/openings/export` | B | owner, admin | yes | 202; session portal; body `linkId`, `format`; `X-Oversight-Request`, `Idempotency-Key`; async (poll) | the academy's own export of its log of openings: the WHOLE log of the link (default: the first linked), every line since it began and not the few the page shows (`getWhatWeShare`), as a job like `requestExport` makes (`getExport`, `createExportDownload` and `cancelExport` answer for the academy that asked, and for nobody else). `format` is `csv`. The file holds adults only (the officials who opened, their role and office, when, what kind of record, why): no child, no named record, no figure about children, so `suppression` is `null`. Not in the authority's exports log. `invalid_argument` (field `format`, reason `unsupported_format`); `not_found` for a link that is not the academy's; `failed_precondition` reason `not_linked` for a link with no log; `resource_exhausted` (`too_many_exports`) past five open jobs |
| `getExport({ exportId })` | `GET /oversight/exports/:exportId` | B, C | the official or the academy that asked | no | 200; session either | the job as it is now; **poll it**: the answer carries `etag` (the HTTP adapter sends `ETag` and may ask `If-None-Match`, answered `304` while nothing changed) and, while `queued` or `running`, `retryAfterSeconds` (`Retry-After`): the client waits that long, then backs off (1 s, 2 s, 4 s, at most 10 s) |
| `createExportDownload({ exportId })` | `POST /oversight/exports/:exportId/downloads` | B, C | the official or the academy that asked | yes | 200; session either; `X-Oversight-Request`, `Idempotency-Key` | a signed `GET` URL for a `ready` file, **5 minutes**, audited (`downloaded_export`). `failed_precondition` with reason `not_ready`, `expired`, `cancelled` or `failed` |
| `cancelExport({ exportId })` | `DELETE /oversight/exports/:exportId` | B, C | the official or the academy that asked | yes | 200; session either; `X-Oversight-Request`, `Idempotency-Key` | stops a `queued` or `running` job (`cancelled`, audited `cancelled_export`); cancelling a cancelled job answers it again; any other state is `failed_precondition` `already_done` |
<!-- gen:routes:end -->

### The generated parts

Three files are made from `OVERSIGHT_ROUTES` and the TypeScript types of `src/contracts/`, by
`packages/oversight/api/scripts/gen-spec.ts` (run it with
`pnpm --filter @academorix/oversight-api gen:spec`; `gen:spec:check` only checks):

- the tables between `<!-- gen:routes:start <key> -->` and `<!-- gen:routes:end -->` in this file (one per
  domain, plus `contents`; every other line of the file is hand-written and the generator never touches it);
- `apps/academorix/docs/src/internal/specs/oversight-api.openapi.json`: OpenAPI 3.1, one operation per call (`operationId` is the method
  name), its path, query and header parameters, the request body, the success and error responses of
  section 7.2 (including `202` for a governed write and `409` for a stale revision), the two cookie
  security schemes and `x-oversight` (level, who, step-up, idempotent, async, governed);
- `packages/oversight/api/src/core/http/schemas.generated.json`: JSON Schema 2020-12 of every call's
  input and output, derived by the TypeScript compiler API from `OversightCalls` (a union is `anyOf`, a
  union of literals an `enum`, a branded id a string, `LocalizedText` an object with a required `en`,
  `Page<T>` an object with `items`, `nextCursor?` and `total`).

A route's wire input is the call's input minus what the route moves: `pathParams` go in the path,
`query` in the query string (an array is repeated, `?a=1&a=2`), `body` in the JSON body, the
`idempotencyKey` in the `Idempotency-Key` header (spec 7.4) and an edit's `revision` in the body or the
`If-Match` header (7.5). Every field of the input is in exactly one of these places (tested). A read is a
`GET`; the exceptions (the steps of a sign-in conversation, the keep-alives, two reads whose input is
a polygon or a list of gaps) are `OVERSIGHT_READ_EXCEPTIONS`, each with its reason.

### Small safety counts

Counts that are not counts of children as such (concerns raised, referrals, incidents, emergency
alerts) are `SafetyCount` (a `BandedCount`): exact at the level of an office or the whole
jurisdiction, and banded around the authority's floor below that (a single area, one academy),
because a 1 in a small place can point at a family. **DPO to confirm** the level at which banding
starts and whether incident counts need it.

## 5. What the demo adapter fakes, and what the backend must add

| The demo shows | The backend needs |
| --- | --- |
| Authority, officials, reach, capabilities | `services/oversight/authorities`: the Authority account kind, officials, roles, reach; host-only session; SSO per authority |
| Jurisdiction profile | the profile as authority configuration, with validation (`minCount` at least 6) |
| National and per-office figures | the academy-side figures job and outbox per owner service, suppression in the academy's context, the authority's aggregates store |
| Live counters every 5 minutes | the near-live counter feed from academies that report sessions |
| "Triaged on time" rate | **a new event at triage (severity and on time, ids only). It needs the DPO sign-off of open decision I before it goes live.** Until then only "concerns raised" (a count of `concern_raised` alerts) exists |
| Incidents by kind, signed off in time | new aggregate use of incident data; needs a legal basis (study 02, section 7) |
| Scores, bands, median trend | the standards pack and scorecard computation |
| Alerts feed | the rules engine over events and figures |
| Assistant brief | the authority's written agreement, then the assistant service on authority data |
| Assistant answers | canned: seven suggested questions, two offered drafts, and free text matched by a few words. The demo sends nothing anywhere. The backend needs the assistant service working only on the authority's own store, with the caller's reach and suppression applied before any figure reaches a model, the refusal rules as code in front of the model (not as a prompt), and the audit entry of each question and answer. In the demo the Assistant is on for the first sample authority and off for the second |
| Assistant drafts | canned, from the sample world's own records: the brief is for the planned visit of 18 Nov to the first academy (its licence date, band, score, last visit, checklist 14 of 32 not on file, one requirement in review are the fixture's; "3 staff files chosen at random" is the board's); the reminder goes to the two academies of the first aid answer, and its two sentences ("What our records show", "What we ask") are written for the demo, the board draws only its button; the case summary sets out the second academy's open case (opened, notice, warning, 2 corrective actions overdue, a late appeal) and the next steps its ladder allows, and its wording is written for the demo too. "Incidents reported this month" under a refused child's name is 2 for that academy in the fixture and is only ever answered as a band. `sendAssistantDraft` marks the draft sent for that official in the demo state (cleared by the reset) and sends nothing: the backend needs delivery (the inspector's inbox, the academy's portal), the edited text kept with the sent copy, and the audit entry. "Edit" in the demo changes the text in the open panel only |
| Inspectors and the Assistant | the demo gives the inspector role the Assistant, so that an answer cut to one office can be shown; whether inspectors have it is the authority's roles matrix |
| Safeguarding by office and by academy | **the count events at triage and at referral (ids, severity, on time; no case id), which need the DPO sign-off of open decision I**, and each academy's "lead named" and training coverage from its requirements. The demo names twelve academies; the rest exist as counts |
| "Ask for a lead" | a requirement added to the academy's Requirements page with its due date and who asked. The demo keeps who asked and when; nothing reaches an academy. "Ask all" is not in the contract |
| Reports catalogue, schedules | report definitions, saved views, the scheduler and its retry, sends as links that need sign-in. The demo's catalogue and its three sample schedules are fixed; every report has a body on the sample world (figures worked out for the caller's reach, some of them the fixture's own such as waits, coaches by level and emergency alerts); a schedule made in the demo is kept in the fixture state and nothing is ever sent; a print is the browser's, a CSV is made on the device from what the screen shows, and no spreadsheet is made |
| Exports | the export job (PDF, CSV, XLSX with the screen's suppression) and its audit entry. The demo records the line and makes no file |
| Named record requests | the requests store; the academy's side (share, ask a question, refuse, withdraw) in its console or portal; the secure view of the record served from the academy's own region with a watermark drawn server-side; expiry by clock; the three logs of each opening; identity shown only inside that view |
| **An approved request waits for the academy** | the contract's own order, no shortcut: `approveRequest` moves the request to `awaiting_academy`; to read the record in the demo the academy side is signed in as that academy's owner (the demo menu, `signInAsAcademy`) and shares it (`shareRequest`). The shared record of a request made in the demo is a fixed sample of its kind |
| Public register totals | a real search. The demo names eleven licensed academies; a sport or an area counts all of its academies from the figures (a sport inside an area is an estimate), and a search by words finds named ones only |
| Portal | the portal's own sign-in and session (the owner, verified with the authority's scheme), the requirement uploads, findings replies, CSV upload with the same checks, and the import API (`names_not_accepted`, `unknown_field`, `totals_mismatch`, `wrong_academy`, `key_revoked`, `already_reviewed`, `late`, `duplicate`). The demo opens the portal as the owner of the sample academy that reports through it, and checks names by field name only |
| Pictures of officials and academy staff | the files service: an official photo per adult, its approval, the derived variant and a signed URL per answer; the drawn character while no photo is approved. The demo answers paths under `/people/` of the app's own files, each person exactly as the design boards draw them: eight cropped portraits of the fictional cast and twelve drawn characters (first authority only), one file per person, never shared. Every other sample adult, and every adult of the second authority, has no `picture`: the app shows their initials until the design lane draws them |
| Per-office split of the sample figures | sample only: the board gives the split for academies, athletes and median score; the rest is the fixture's own |
| Overdue inspections by area | sample only: the board gives the office totals (seven, six and six); the split by smallest area is the fixture's own. The backend counts inspections past the risk plan's date per area |
| Map filters by band and licence state | answered from each area's figures, as the register's are; two filters together are an estimate |
| Hexagon cells | the hexagon aggregation job (a fixed grid per jurisdiction, athletes counted at the branch, suppression per month) and the statistics office's population estimates as an imported layer. The demo lays cells out around each area's centre and invents their figures |
| Coverage | a routing engine on self-hosted road data in the authority's region; the demo draws a circle of 0.75 km per minute around each venue, places venues around each area's centre, and uses the board's gap figures for every sport |
| Map tiles | self-hosted tiles in the authority's data region (the demo uses a public tile service as a placeholder) |
| Entity drawers | each kind composed from its own domain's store |
| Register totals under a filter | a real query. The demo names twelve academies and answers a filter's `total` from the figures of each area; two filters together are an estimate (each one's share of the area, multiplied), and a search (`q`) finds named academies only |
| Scorecards down to the standard | the standards pack as configuration (standards, weights, gates, floor and target of each rate) and the scorecard computation with its monthly snapshots. The demo holds points per pillar and shares them out over the standards |
| Staff and credentials | the coach register and each academy's credential statuses, sent as status, dates and four characters of a reference. The demo names up to five staff per academy (fourteen for the first) |
| Licence history, requirements, activity | the licence record with its renewals, the requirement status per standard, an event log per academy. Officials' notes ("a note for the authority's officials") are on the canvas and not in this contract yet |
| Inspections calendar, leave, closure days | the inspections store, the inspectors' calendar (leave), closure days an academy marks per branch, and a rule for working days per jurisdiction (the demo counts Monday to Friday) |
| `planInspection` | the write, its audit entry, the notice to the academy on the right day, and the hiding of unannounced visits from the academy's side |
| "Due by risk" | the risk model over findings, cases, late reports, evidence verified and time since the last visit. The demo's list is fixed |
| Cases, steps and four eyes | the cases store with its append-only timeline, **a pending state between "issued" and "approved"** (the demo records the approver and applies the step at once; `can.approve` is the capability only), the academy-side notification of each step, the link to the fines system (reference, amount, status), appeals and their committee |
| Public register effect of a measure | publishing a safety measure at once and others after the appeal window. In the demo a measure issued on a case shows in that case's `publicRegister` only; the academy's licence status elsewhere does not move |

Sample numbers that are the fixture's own, not the canvas's (milestone 3): the per-office split of
the month's inspections (4 / 15 / 4 visits, following the visits listed) and of cases closed this
year (9 / 12 / 10 of 31); every visit of the month but the four of today, the planned one of
18 Nov and the one of 10 Nov, and each visit's number; the visits before November but the ones the
boards date; the cases numbered 036 (a warning about pool checks) and 009 (closed), and every
timeline but the first; the weights of the standards inside a pillar (the boards give them for two
pillars) and each academy's points per standard but the first's two pillars and the failed gate's;
score history of every academy but the first; requirements of every academy but two; staff names,
roles and credentials but the eight the board draws; masked reference endings; licence first-issue
dates and application numbers but the first's; the risk list after its first three rows; branch
athletes of the second two-branch academy. (The inspector's leave and the closure day are the
boards'.) Where two boards disagree the fixture follows the academy's own board: the pillar points
of the paused academy (9 of 20 for people, as its scorecard, not 6 as the case board), and "last
inspected" follows the listed visits, so the portal football school shows 4 Nov, not 2 Apr.

Sample numbers that are the fixture's own, not the canvas's (milestone 4): triage in time for the
third office (46 of 52, so that the three offices add up to the board's 199 of 212; the board
prints 90%); staff trained per office (297, 423 and 271 of each office's staff, giving the
board's 89%, 91%, 83% and 88%); the safeguarding rows of the six named academies the board does
not draw, and which unnamed academies have no lead (two in the first office, three in the
third); when each report was last run and what suppression does to an export of each; the five
closed requests the board does not draw (numbers 0055 to 0097) and every request's reason but
the ones the boards print; the references of athletes on a register (`ATH-•••• nnnn`); the
session register, staff credential and complaint a request made in the demo shows; ages, final
inspections and websites of the academies the public boards do not draw; academies on the
register per sport but swimming (38); the split of the portal academy's girls and boys aged 12
to 17 (10 and 51, 3 and 21: the board prints the totals and hides these cells); its staff with
each credential; its incidents by kind (5, 1, 1, 0 of the board's 7); coaches with first aid
expired per academy count (2, 2 and 3 academies for the board's 3, 2 and 4 coaches); the owners
of the academies but the three the boards name; the second authority's contact, legal bases and
reference prefixes. Where boards disagree: the bands by office in the minister's report follow
the figures every other screen uses (the board's own split differs by one or two per office);
the per-academy concerns in 12 months now follow the safeguarding board; the portal home's
requirement counts (1 needs you, 1 in review, 4 self-declared) are the portal board's and differ
from the officials' view of the same academy; "Art. 15" names both "Records" (requests boards)
and "Pools and equipment" (case boards) in the first authority's law.

Sample numbers that are the fixture's own, not the canvas's: the per-office split above; two
unnamed late academies beside the named one; the academy the sample safeguarding alert names (for
the safeguarding lead only); each named academy's staff, open findings, cases, requests, incidents
in 12 months and last inspection; the pillar points of every scored academy but the first (each
adds up to the academy's score); the Arabic names of academies and officials; which borrowed drawn character each sample adult
without a file of their own is shown as; every figure of the
heat map cells; the places and figures the second sample authority shows.

The states of canvas version 11 on sample data: the first run reuses the twelve named academies
as the ones invited (five linked, three on the portal, four waiting: the board's numbers and
names), with the board's "4 of 6 steps", pack version 1 of 28 standards published on 12 Nov and
requirements due from 1 Dec; the first figures are worked out at 02:00 the night after the sample
world's today; the reminder is the fixture's own write. The day standards results join the
register (30 Jun 2027) is the board's. The safeguarding totals without triage times are the same
sample figures with the triage fields left out.

Inspections in the field on sample data. The device is the browser's: the inspector app keeps its
own outbox in IndexedDB and sends it through the same calls (the fixture knows nothing of an
offline switch). The demo's device key
(`getInspectorDeviceKey`) is worked out from the official's id so a reload answers the same key; it
is not secret and is no stand-in for the server's random one. A photo is a file the person takes or picks and uploads (`visit_photo`,
`quick_note_photo`); the fixture's "check for a person" is a test of the file's name (a name with
person, people, face, child, kid, selfie, team, group or player in it is taken for a photo with a
person). There is no signature
pad and no biometric sign-off: the representative "signed" or "declined" is a choice. Travel
times of the sample day are the board's; for any other day they are a plain estimate from the
distance between two branches (the backend takes them from a traffic source), and the stop with
"address only" is fixed in the fixture. The checklist: the 32 items and which 18 are answered
from records are the fixture's (the board gives the two totals and the follow-up's fifteen item
titles, which the fixture words for any sport); a visit made before the demo shows every item
met but one on-site item per finding it recorded. The follow-up's two open findings carry the
tablet board's dates (raised 29 Sep), not the date of an earlier visit in the calendar. The
owners' phone numbers are invented, with each authority's own prefix. Corrective actions: the
board's eight rows and the follow-up's two are the only rows (ten of 61); numbers but the
board's `-0188`, the split of waiting / replied / accepted by office (38 / 15 / 24 in all, the
board's), the generic history of the nine actions the board does not open, and every sentence
of a reply are the fixture's. "Add to case" records the link on the action only: no step is
added to the case's timeline. Search matches an academy's name and an action's number, not the
finding's words (the server holds no wording). The score does not move when a visit closes: the
boards do not say it does, and the nightly figures job owns it.

Standards and evidence on sample data. The pack is the one the scorecard already uses: its 28
standards keep their keys and their pillars (the boards draw premises under licensing and call
some keys differently; the background check is therefore the sixth standard, not the board's
seventh). How each standard is renewed and verified follows the boards where they draw it and is
the fixture's elsewhere. Only the background-check standard carries the boards' full detail
(measure, grace, comparison of versions 2 and 3, 198 / 3 / 13); for every other standard the
"what it asks" sentence is the catalogue's and the academies that do not meet it are a fixed
figure per office. The draft holds the boards' one change; a change saved in the demo can switch
the gate and, for the background check, remove the grace: weights, measures and renewals cannot
be edited. The effect of a change, the predicted effect of publishing and the "would fall
below" of the rule draft are fixed figures per office, not a computation over academies. The
second approval is real in the demo (sign in as the chairman), but no notice is sent to any
academy, there is no email, and "Karim Saad changed this draft" (two people editing at once) is
not simulated: the `aborted` answer exists and is reached only with a stale `revision`. The
publish form's "saved as you type" is the address of the open step, not a stored draft of the
form. The rulebook: seven rules, their versions and the one draft are the board's; "Add a rule",
"Export", "Templates", "Compare" and the full text of a rule have no call. The other authority's
pack is read only and has no page per standard.

Evidence: nineteen named items (the board's eight rows, one for each requirement the academy
pages show "in review", one escalated, four decided this week); the other waiting items of the
badge's 37 belong to academies the sample world does not name and are counted, not listed. There
is no file store and no file: `openEvidenceDocument` answers a sample first page as fields (the
board's certificate for the insurance item, a generic page otherwise), the signed link is an
expiry time the screen counts down, pages two and three do not exist, and zoom has nothing to
zoom. "In the academy's log and yours" is the demo's list of openings; nothing reaches an
academy. The checks beside a document are a fixed list per kind of evidence and are not ticked
by the server. A decision moves the academy's requirement counts and the queue; it does not
change the academy's score (the nightly figures job owns it). "Self-declared items count half"
is a sentence, not a computation.

Access, audit and settings on sample data. Nothing is sent, checked or contacted: an invitation
and a removal wait for an approver for ever (there is no approval call for them yet: the
backend adds one for the chairman), a reminder is a date, a delegation is recorded but does not
yet change who the cases and requests accept as second approver (the backend reads delegations
in the one chain table). The officials list is the board's nine: the eight sample officials
(the internal auditor is new, for both authorities) and the invited reviewer of another
organisation, who is a row of the list and of the log but cannot be signed in as. The extra
roles, each official's sign-in method and last-active time, the two sample delegations and the
two recent approvals are the board's; an invited person's name is made from the address until
they accept. The fine threshold of the second sample authority is the fixture's. The audit log
holds the boards' fifteen lines of 9, 13 and 14 Nov plus one line per write made in the demo's
access, audit and settings screens (other domains' writes do not reach it yet: the backend
writes a line for every opening, request, decision and export); the board's "1 to 5 of 213" and
"212 reads" are sent as the access's `reads`, not as lines; line numbers `AUD-…` and export
numbers `EXP-…` beyond the boards' are the fixture's. The auditor's window is not enforced by
the sample clock: only "End access now" closes it. The sample of cases names the fixture's own
case numbers for the board's four academies. Single sign-on: no directory is contacted; the
connection, certificate, attribute mapping, the twelve groups, the sync and the break-glass
accounts are the board's sample with each authority's own host and names, the unique id and
the token are endings only, and a "test sign-in" answers the board's result. "Add a mapping",
"Replace token", "Test the account", uploading metadata and copying a note for the IT team have
no call. The brand: a draft and a publish are kept in the demo state and a published brand
really becomes the authority's brand of the session (colour, heading face, initials); the two
logo files, the tab icon, the app name, the start language, the DNS check ("Check DNS now"
moves the checked time only), the email sender and the letterhead on real reports are states
or values only, and the contrast gate is the app's theme engine, not the server's. Connections:
the eight cards are the board's with each authority's own names for its systems (the sign-in
card is the authority's staff directory: no national identity scheme is named); "Try again"
answers connected and "Ask to connect" records the day; "Add a connection", "Disconnect", the
check log beyond four nights, references, "What is sent" and keys have no call. Boundaries: a
chosen file is never read or uploaded. Its name and size decide what the check says (a
`.zip` gets the board's findings: 48 shapes, no projection file, 3 outside, 2 that cross; a
`.geojson` is ready with 45; anything else is refused in words, as is a file over 50 MB), and
an import draws that many sample hexagonal outlines on the landward side of two areas (62 % and
38 % of the shapes), which the map shows as "Planning zones" inside the caller's reach. Counting
figures inside an imported boundary is not built.

Alerts (board CcAlerts): the 23 open alerts are the fixture's list of the board's 4 serious, 13 warning
and 6 information alerts, split over the three offices as `OFFICE_FIGURES.alerts` says (the office
split of the first two levels was moved to make the board's two serious alerts in the Sharjah slot add
up: Abu Dhabi 1, Dubai 1, Northern 2); the board's page 1 names eight of them, the other fifteen and
their dates are the fixture's, and three earlier dismissed alerts fill the "Dismissed" tab. The board's
page 1 is not in "serious first, then newest" order itself; the fixture sorts as the board's footer says.
"Licence measure in force" on the board is the alert the wall calls "Appeal decision due"; the fixture
keeps one signal and one wording per signal. Only the "sessions below ratio" alert has the board's
figures, age bands, six-week history and three-step story; every other alert has its rule and one
story line. An alert dismissed in the demo leaves the wall's and the session's counts. "Alert rules"
(the board's button) has no call. The call centre sees the list and no action.

**Onboarding (boards CcSignIn, CcBetaAccess, CcBetaRequest, CcPilotSetup, CcPilotInvite, CcPricing).**
The sample invitation code is `NYSA-DEMO-7Q4K-41K` (the board shows it as `NYSA-DEMO-•••• 41K` and
the fixture accepts the masked form too); the second authority's is `CRYSO-DEMO-3M8P-17M`. The
gate is the demo menu's "The beta's invitation code" switch and is off until it is switched on. A
request made on the form is kept in the demo state and sent nowhere (the receipt says so); its
numbers follow the board's `OA-2026-0019`. An address signs in as the official whose name it is
made from (`first.last@` or `f.last@` at the authority's own domain); `k.darwish@` (the second
authority's `k.dahl@`) is the directory account with no Oversight group, and a local part of
`expired` is the answer that arrived too late (reference `SSO-2611-7Q4K-C2`). No directory is
contacted and no passkey exists: a passkey for an address outside the authority is `not_found`.
The pilot is the sample world's twelve academies: the board's eight invited (three accepted,
two waiting, two on the portal, one on the import API) and four not invited yet, which the demo
can invite; the pilot's officials (nine, seven approved), the report's measures (31 of 34
evidence items reviewed, six inspections on the tablet, 14 of 17 questions answered) and its two
recipients are the board's numbers, not worked out from the sample world. "Academies linked or
reporting" counts the academies invited. Step 3 (officials) stays "to finish" until it is marked
done; the board draws no page for steps 1 and 3, so the app shows the plainest reading. The
plan's 214 academies are the register's total; a band is chosen by that number; the fees, the
VAT rate and the dedicated cell's price are the fixture's for each authority (the board's for
the first, invented for the second). Accepting the quote and asking for a briefing are kept in
the demo state: no contract exists and nobody is told.

### Appeals and the ladder (boards CcAppeal, CcEnforcementMap)

| The demo shows | The backend needs |
| --- | --- |
| An appeal "filed by the academy's owner" (two sample appeals, and `fileAppeal` for a demo flow) | the academy's portal and console filing it, with its documents as file slots; the demo keeps the grounds as typed and the number of documents, never a file |
| The window to appeal | `appealWindowDays` in the authority's profile (owner decision of 15 Nov: 14 days for a fine, 14 for a warning, 30 for a measure); the sample cases' dates agree with it, and the contract suite checks them |
| The committee chosen by a rule | the roles matrix choosing who may sit and the case's own record of who acted. The demo seats the safeguarding lead as chair, the first eligible inspector and an analyst; a seat lets its holder open the appeal outside their reach and without the cases section |
| A hearing set three weeks out on the next working day | the committee's calendar and the room. The demo lets the committee record a decision before the hearing's day; the hearing is "held" when its day has passed. "The owner attended" is only said after that |
| A confirmation "with a passkey" or "with your sign-in" | a real second factor on each member's agreement. The demo records the method chosen and the time |
| A decision moves the case and the licence on the case, its register line and the academy's page | the register and the academy's Activity reading the decision event. Figures that count licences by status (the overview, the wall, the map) do not move in the demo |
| The ladder's example | read from the sample case that has a measure on the register; the "correction" entry the board draws to show append-only is explained in words, no sample case holds one |
| The fine schedule and measure maximums | the authority's pack settings; invented for the second sample authority |

Academy record (boards CcAcademyLicence, CcAcademyShared): the documents of every academy other than
the Elite one are generated from one template (dates, the kinds, who sent them from the academy's
named staff); only the Elite academy's nine documents are the board's own. The board's example of
sessions within ratio for the gymnastics academy (98.6% of 410) is 404 of 410 here, which reads
98.5%. The "Shared automatically" figures are the board's eight rows with the fixture's numbers for
every academy but the Elite one; the board prints the academy's injury count exactly ("Injury 9"),
and the contract's rule for an academy's safety counts is a band, so the fixture sends a band and
the screen prints "6 or more". The openings by officials are the board's four rows for the Elite
academy (27 in all, since 2 Sep) and a template of four for the others (6 in all), the board's
"approved by Rashid Karim" is not part of an opening's reason; an opening made in the demo (a
document opened) is added to them. "Ace Padel Club waiting to accept" on the board is a linked
academy in this sample world (its figures began on 22 Sep): the waiting state is shown for the
applicant and, while the demo shows the first day, for the four academies that have not accepted.
A document is never opened: the call answers that a link works for five minutes. The legal
channel of a refused request records a reference and sends nothing anywhere. Facilities: what is
at a branch is derived from its sports (counts of pitches, courts, pools); the checks are the
board's sample values.

### Participation (boards CcParticipation, CcPathway)

| The demo shows | The backend needs |
| --- | --- |
| National and per-office totals (18,460 athletes, 7,199 girls, ages and sports) | the figures job: active athletes per academy from enrolment, counted once across sports |
| A sport by age table for any place | the same job at cell level. The demo fits each sport's age profile to the margins of each office or area and rounds so every row and column adds up; only Umm Al Quwain's table is the board's own, with its four hidden cells marked as the board marks them. Girls by sport follow the board's shares and add to the 7,199 |
| Reports-through filter | athletes by reporting channel. The demo gives 35% Academorix, 50% free portal and 15% other software, applied to every cell: the board gives academies per channel, not athletes |
| Active athletes by month for 24 months, and the girls among them | monthly snapshots. The series is the fixture's own, ending at the board's 18,460 and 4.9% on November 2025; the girls' share rises from 36.8% to the board's 39% |
| New registrations 1,240 in 30 days (2.4 times for a term, 8 for a year); attendance 84% | registration events and attendance as a share of sessions booked. The longer periods are scaled, the demo does not recount |
| Retention of those who joined in November 2025, by area | cohort tracking per athlete, aggregated before it leaves the academy; the board gives it by area, the demo keeps it by smallest area |
| The pathway of swimming (3,150, 410, 96 and 22 athletes by stage, 212 coaches, 12 nominations) | the federation's squad lists and registration system, linked by a nomination the academy sends with the guardian's consent. The demo signs the official in as the analyst or the head of licensing: the federation's own technical director cannot sign in (access shows that person as blocked), so the pathway is open to any official with the participation section and is not cut to one sport |
| A nomination as `ATH-•••• 2290` | the reference of the nomination, never the athlete's id; the federation's system holds the name |

### Referral hand-off (board CcReferralFlow)

| The demo shows | The backend needs |
| --- | --- |
| The referral clocks (1, 24, 72 and 168 hours to triage, the same to report after triage) and 15 minutes before the deputy is called | the pack's settings for both; the board draws them as a proposal until a lawyer answers which body receives a report and how fast (its questions 6 and 7 are not on the screen) |
| A sample record (the body, a masked reference `CP-•••• 4471`, 14 Nov 14:20) | nothing of it reaches the authority: the real record is in the academy's safety service. The sample is invented for each authority and stands for what the academy's lead sees |
| Referrals made 3, one in each office, all within time; none late | the count event at referral (academy code, severity, on time yes or no; no case id), which needs the DPO sign-off of open decision I together with the triage-time event. The board's "late" state (2 of 3 within time) is drawn from the data when a late count exists; the sample world has none |

Compare (board CcCompare): the board's example numbers for the other two academies (Marina's 22 of 24
staff, Falcons' pillar points with Family feedback not yet scored) differ from the sample world's
own scorecards, which the compare screen must agree with; the compare call uses the scorecards'
numbers, so Falcons' family feedback is scored (21 answers) and no academy of the sample world shows
the "weight spread" note, which the call sends for any academy under 20 answers. The board's
"Of 38 incidents" is a banded or hidden count here, because an academy's incident count is below
the rate base.

**The academy's side (boards AcRequirements, AcWhatWeShare, AcInspectionVisit, AcFinding, AcRequest, AcBadge, AcLinkAccept).**
The pages are the academy's own console in the real product; the demo builds them as sample pages and
signs them in as one of eight sample owners (the academies that run on Academorix) or, for the
first academy, its admin, who has no money permission; the choice is the demo extension's, and no
real sign-in, "Confirm it's you" passkey or role exists (the passkey step is a button). The first
academy has the boards' own content: 45 requirements in five groups (28 of the authority's pack, the
federation's 9, the payment provider's 3, Academorix's safety 2 and the law's 2, with one rule coming),
31 figures shared each night of which eight are listed, nine documents of which three are listed, and
27 openings of which four are listed; the 32 checklist items split by the pack's own sections, so the
sections' counts differ from the board's; the visit of 18 Nov, its four tasks (two done) and the
closure day that appears only when a visit falls on it. Every other academy has what the sample world
says of it: its requirements from the pack's standing, its visits, corrective actions and requests;
the figures shared are the first academy's board numbers with the academy's own staff counts.
A file is uploaded through the files calls (`createUpload`, the bytes, `completeUpload`) and named by its `fileId`;
a photo with a person in it is refused by the scan (`photo_refused`), as on the inspector's tablet; the officials see the
reply's words and the kinds of its files. Sending a requirement does not reach the authority's evidence queue,
and an academy's asking to move a visit changes no visit: both are kept for the academy's page only.
A reply to a finding, a shared, refused or withdrawn record and an accepted link do change the
officials' screens (corrective actions, requests, the pilot's links). The federation's link starts
as waiting so the accept flow can be walked; the authority's link is accepted already, except for the
academies the pilot lists as waiting. The unannounced-visit state of board AcInspectionVisit cannot be
shown on the sample clock (the inspector arrives after "now"). The badge's site address is built from
the academy's name and the product's own site host.

**The import API's guide (board PortalApi).** The doors (22 through the import API, 151 through the
portal, 41 on Academorix, 214 in all), the vendors (two invented, with their academies) and the error
examples (240 rows against a total of 242, a key stopped on 2 Nov 2026, a duplicate at 02:04) are the
board's numbers, not worked out from the sample world; the late academy and the licence number in the
hard case are the sample import academy's. The sandbox, the keys and the endpoints do not exist.

### Calls (board CcCallCentre)

| The demo shows | The backend needs |
| --- | --- |
| Inbound calls on a script of the fixture's clock (three in each six minutes, each ringing for forty seconds, then missed unless answered; a wrap-up of forty-five seconds), and a provider status the demo menu sets | the telephony system (vendor undecided; the contract is vendor-neutral): caller identification, the call's own record, the queue and the transfer to the child protection line, with events the server turns into this desk |
| Look-ups on the register's facts | the same read model as the public register, with the complaints module's history. The demo's history is two complaints on the academy with the pause |
| A complaint's text | kept nowhere: the demo keeps topic, relation, who and when, and the number masked. The backend keeps the complaint with the same exclusions, a retention rule, and a process that tells the academy within the working days shown |
| "Pass to Licensing, <office>" and "the academy is told within 2 working days" | a work queue for the office, and the notice to the academy without the caller's name |
| A serious alert for an unlicensed operator and for a safety call | the alerts rules engine reading the two events. The demo adds one to the rail's alert count and, for a safety call, one concern raised in the safeguarding figures; the alerts list, the wall and the overview do not show them |

The call centre is also refused the Reports section; the page it lands on says so and offers the lookup.

National view (boards CcNational, CcNationalAr): the board counts late reports 1, 0 and 2 and
overdue actions 2, 0 and 6 by office; the sample world's own per-office figures (late 1, 1 and 1;
overdue 1, 1 and 6; both add up to the board's 3 and 8) are the ones sent. The "2 officials" and
"4 officials" of the board's organisation panel are not counted (the sample world has one inspector
for each of two offices); the panel lists the leaders by name and each office's academies. The
"oldest due 21 Oct · Desert Falcons Basketball" line is the fixture's. "Export" is not built (no
call). Opening an office's academy list does not yet write a line in that office's audit log. The
Arabic board (CcNationalAr, a different jurisdiction at 20,412 academies) is the register in Arabic
and is not a separate sample authority.

Score guide (boards CcScoreMap*): the worked examples are the boards' own numbers sent as examples:
first aid 13 of 14 (92.9%, floor 85, target 100, weight 4, 2.1 points), the people pillar's 17.1,
the total 85.9 shown as 86, the pillar with too few family answers (12 of 20: 49 of 90 makes 54),
the failed gate over a score of 74 (insurance lapsed on 1 Nov), the nine self-declared items worth
5 points, and the publication dates (review window 1 to 14 Jan, register from 15 Jan, the first
score of the new swimming academy on 14 Dec). They are not recomputed from the sample academies, which
have their own scorecards; the guide's "Part 2" indicators (athletes, new this term, girls, still
training) are not sent, because they are counts of children and the screen only says they stay out
of the score.

### Search, requirement drawer and map rules (boards CcRail, CcEntityDrawersP1, CcGisRules)

- The top bar's search (`searchAcademies`) runs over the sample world's academies the caller can
  reach; the app asks after 200 ms of no typing and from two characters. Command K or Ctrl K opens
  it from any page, Escape closes it; nothing typed is kept or sent anywhere else. A result opens
  the academy's drawer; the rail's pages are listed beside the results.
- A requirement's `asked` date is five days before the demo's today for one the academy owes, and
  `due` is 14 days after it; for one in review `asked` is the sent date of its detail. The backend
  must send the real dates of the request it made. The demo's reminder (`remindRequirement`) is kept in
  `requirementReminders` of the fixture state and cleared by "Reset demo data"; the backend sends
  the academy's email and notification and records it in the audit log.
- The map rules' figures are the product's, the floor and base the profile's. The worked example's
  cells are invented figures written for the explanation. The links are samples with a
  `SAMPLE-KEY` placeholder: no key is created, copied from a server or revocable in the demo.

### Session, sign-in and step-up (7.8)

What the demo adapter plays and what the backend must add:

- **The other parties are the demo's.** There is no identity provider, authenticator, mailbox or
  academy sign-in: `api.demo` answers for them (`answerAsIdentityProvider({ state, outcome })` gives
  the `code` or `error` a redirect would bring back; `simulateAuthenticator` and `simulateNewPasskey`
  make the WebAuthn answers; `getDemoAuthSamples` gives the sample codes). The sample second-factor and
  e-mailed codes are fixed and public; the sample invitations are `sample-invitation` (a colleague),
  `-outside` (a reviewer: the e-mailed code enrols a passkey and opens no session), `-expired` and `-used`, and one `invite-<id>` per official invited
  in the demo. A real server verifies the provider's signature, `state` and `nonce`, the WebAuthn
  signature and origin, and sends a real mail.
- **Time is the adapter's clock** (`FixtureOptions.clock`; the device's by default): sessions expire,
  locks end and rate limits reset by it, so a test moves time by moving the clock. `session.now` stays
  the sample day; `auth.serverNow` is the clock the lifetimes run on.
- **Every demo sign-in counts as just verified** (`stepUp: "demo_fresh"`): no write answers
  `reauth_required` until a screen completes a step-up, or the demo's `setDemoAuth({ stepUp: "stale" })`
  ages it. `setDemoAuth` also sets how long the session has left and ends it as if from another
  device (`revokeCurrentSession`). "Reset demo data" clears sessions, locks, passkeys, invitations
  and the portal's session.
- **Each official has one sample passkey** (until removed) and, on first sign-in, two other devices in
  their list. Any host the demo is opened on (`localhost`, `*.academorix.com`, `*.academorix.online`,
  `*.pages.dev`, `*.workers.dev`) is the authority the demo menu shows; an authority's own hosts and any
  other host behave as 7.8.7 says.
- **A second factor not held yet** is a demo switch (`setDemoAuth({ secondFactor: "missing" })`): every call but the personal
  ones answers `second_factor_required` until `completeStepUp` (the platform's `realm_second_factor_required`).
- **A suspended member** (`updateOfficial`) does not sign in through the demo's provider (`not_an_official`); a sync never lifts it.
- **Audit lines** the demo records: sign out everywhere, a session ended on another device, a passkey
  added, the last passkey removed, a step-up, an account locked. It records none for events with no
  signed-in actor (an invitation accepted or asked for again); the server records those too.
- **Not faked at all**: the cookie (the fixture keeps the session in its state), CSRF, `Origin` checks,
  per-address rate limiting (the fixture has one counter), the second factor's enrolment, an
  administrator's lock (`reason: "admin"` exists in the contract and is never produced), custom domains.

## 6. What the contract does not specify yet

Open work is tracked only in `cbc6fc6270:docs/history/REMAINING-TASKS.md` section 21 (Oversight); this section describes what the contract does not
specify. Every domain of section 4 is specified and has a screen.

- **The inspection spine** has its contract, route rows and fixture since wave 1 (section 12); what is not specified: the
  authoring of packs (drafts and four-eyes publication, platform asks A1 to A8), the report cards for off-site starts, attempted
  visits, exceptions and time on site, a second approver through the approvals engine for an amendment, a mystery plan, a rebind
  and a start approval (they take a step-up and are not held for a second person), the academy's own rotating licence display,
  the alert row an immediate danger raises, and the real delivery of codes and alerts (A14). The platform asks A1 to A14 are in
  `apps/academorix/docs/src/internal/oversight/inspection-wave-1.md` and `apps/academorix/docs/src/internal/oversight/backend-brief.md` section 8.
- **The inspector's sign-off has an assurance** (`closeVisit` `receipt`, `handPhone`, `stampId`) but the older screen still sends
  `signature`; the screens move in waves 2 to 5.
- **Per-figure reads** for the overview and the wall: one call each today, so one failing figure fails the call.
- **"Ask all"** academies for a safeguarding lead (one academy at a time is in the contract).
- **A passkey step-up** and the sign-in host's authority invitation page: the sign-in session's (section 11.2).

## 7. Wire protocol

How a call travels once the HTTP adapter is bound. The contract (`OversightCalls`) is unchanged; this
section is the backend's brief for everything that is not a call's own shape. It is written by hand;
the per-call route tables of section 4 are generated from the route table (section 7.9) and are not
repeated here. The client side is `src/core/errors.ts` (`apiErrorFromWire`, `networkError`) and
`src/react/hooks.ts`; their tests are `core.errors.test.ts` and `contract.*.test.ts`.

### 7.1 Request

- JSON over HTTPS, `Content-Type: application/json`, UTF-8. The session is a host-only, `Secure`,
  `HttpOnly`, `SameSite=Lax` cookie; no request carries a token, an authority id or a role
  (section 1, rule 1).
- Headers the client sends:

| Header | On | Meaning |
| --- | --- | --- |
| `Idempotency-Key` | every write | the contract's `idempotencyKey`, moved out of the body (7.4) |
| `X-Request-Id` | every call | an id made by the client (a UUID), echoed back on the answer and in `ApiError.requestId`; the server makes one when absent |
| `If-Match` | a write that edits a record | the record's `revision` the screen was showing (7.5); the body also carries `revision`, either is enough |
| `Accept-Language` | every call | the screen's language; the server answers texts it makes in it |

- A read is `GET` with its query in the query string; a write is `POST`, `PUT` or `DELETE` with a
  JSON body. A read never changes anything (`getRequestView` and the document openings are `POST
  .../openings` because opening is logged).

### 7.2 Response and errors

A success is `200` (or `201` for a created record) with the call's result as the body, no envelope.
A failure is **the platform's own error**: Encore's error JSON, exactly what every other service of
Academorix answers (`services/platform/service-kit/errors.ts`), so a client of either product reads one shape:

```json
{ "code": "invalid_argument",
  "message": "The grounds name a person.",
  "details": { "fields": [ { "field": "grounds", "message": "Remove the name." },
                           { "field": "code", "message": "oversight_person_in_text" } ],
               "requestId": "7f0e..." } }
```

- `code` is Encore's coarse code, the contract's eight families (`unauthenticated`, `permission_denied`,
  `not_found`, `invalid_argument`, `failed_precondition`, `aborted`, `resource_exhausted`, `unavailable`; a `500` is
  `internal`, read as `unavailable`). **The body's `code` decides the family**, the way `@academorix/api` reads Encore
  (`failed_precondition` and `invalid_argument` are both a `400`); the status decides only when the body is not this
  shape (a proxy's page, nothing).
- `message` is words a person may read.
- `details.fields` lists the field errors (`{ field, message }`, with `row` and `column` for an uploaded table and
  `code` for a field's own stable reason, `PortalReportRefusal`), then the **stable code** as the pseudo field
  `{ "field": "code", "message": <code> }` (`ERROR_CODE_FIELD`, as `coded.*` and `withCode` write it). `details` is `null`
  when there is nothing to add. `details.requestId` repeats the `X-Request-Id` header; `details.retryAfter` repeats
  `Retry-After` (seconds) on `429` and `503`.
- **The `reason` is the stable code.** The word a screen translates (`person_in_text`,
  `same_approver`, `stale_revision`, ...) travels as a code of the platform's catalogue (`ERROR_CODES`): the platform's
  own where it already has the meaning (`reauth_required` is `step_up_required`), else the proposed
  `oversight_<reason>` (`oversight_person_in_text`; snake_case, since a code has the shape `^[a-z][a-z0-9]*_[a-z0-9_]+$`).
  `OVERSIGHT_REASON_CODES` is the table (`src/core/reason-codes.ts`), `reasonCode(reason)` and `reasonOfCode(code)` its two
  directions, and `apps/academorix/docs/src/internal/specs/oversight-error-codes.md` lists the codes the build lane registers before
  `services/oversight` throws them. A refusal with no reason still names a catalogue code, one per family
  (`FAMILY_DEFAULT_CODES`: `sign_in_required`, `missing_permission`, `invalid_input`, `rate_limited`, and the proposed
  `oversight_not_found`, `oversight_precondition_failed`, `oversight_conflict`). A client keeps a code it does not know
  (`ApiError.errorCode`) and shows the server's message.

| Status | `code` | Notes |
| --- | --- | --- |
| 401 | `unauthenticated` | no session, or it ended (`oversight_session_expired`, `_idle`, `_revoked`); the app shows sign-in in place |
| 403 | `permission_denied` | the role does not include it (`missing_permission`); a step-up is due (`step_up_required`, 7.8.5); never used for "outside reach" |
| 404 | `not_found` | also outside reach, with the same message as an id that does not exist |
| 400 | `invalid_argument` | with `details.fields` per field; a stable code for refusals such as `person_in_text` |
| 400 | `failed_precondition` | a state refusal with a stable code (`oversight_wrong_status`, `oversight_same_approver`, `oversight_request_in_progress`) |
| 409 | `aborted` | a stale `revision` (`oversight_stale_revision`): reload and decide again, whether the revision came in the body or in `If-Match` (an Encore endpoint cannot answer `412`; a client still reads a bare `412` as `failed_precondition`) |
| 429 | `resource_exhausted` | `rate_limited` (or `oversight_assistant_rate_limit`, `_too_many_exports`, ...), with `Retry-After` |
| 500, 502, 503, 504 | `internal`, `unavailable` | `unavailable`; may carry `Retry-After` |

The client turns "no answer at all" (offline, DNS, reset, timeout) into `unavailable` of kind
`network` (`NetworkError`), and a call its own caller stopped into `CancelledError`, which is not an
`ApiError`, is never retried and is never shown as a failure.

Headers the server sends on every answer: `X-Request-Id`; on `429` and on `503` `Retry-After`
(seconds or an HTTP date); on every call to a limited class `RateLimit-Limit`, `RateLimit-Remaining`
and `RateLimit-Reset` (seconds); on a replay `Idempotency-Replayed: true`.

### 7.3 Cursor paging

A list takes `?limit=` (1 to 100, default 25) and `?cursor=` and answers `{ items, nextCursor?, total }`.
The cursor is **opaque**: the client sends back exactly what the last page gave and never reads or
builds one. It is stable for the same position of the same query (a keyset, not a page number), and
the order is deterministic, so a row is on exactly one page unless the list changes between asks.
`nextCursor` is absent on the last page. A cursor the server did not make, or one made for another
query, is `400 invalid_argument` with `details: [{ "field": "cursor", ... }]`. `total` counts the
rows matching the query across all pages (it is a `Count`-style figure where it is about children).
Filtering and sorting are the server's; changing a filter starts again without a cursor.

### 7.4 Idempotency

- Every write sends `Idempotency-Key`. The key is made **per user intent**, not per press: a form
  makes one when it opens and sends it with every attempt until the write succeeds or the form is
  dropped, so a retry after a lost answer replays the first result instead of doing it twice.
- The server keeps the answer of a **completed** write (a 2xx) under `(official, method, key)` for
  **24 hours** and returns it unchanged, with `Idempotency-Replayed: true`, to any later call with
  the same key. A replay changes nothing and is not audited again.
- A failed write does **not** consume the key: `invalid_argument`, `failed_precondition`,
  `permission_denied`, `not_found`, `aborted`, `unavailable` and a timeout leave it free, so the
  user may correct the form and send it again under the same key.
- Another request with the same key while the first is still running is `failed_precondition` (`400`),
  reason `request_in_progress` (`oversight_request_in_progress`), with `Retry-After: 1`. The same key with a
  different body is `failed_precondition`, reason `idempotency_key_reused`. A write with no key at all is the
  platform's own `invalid_argument` `idempotency_key_required`.

### 7.5 Concurrency (revisions)

A record that more than one official can edit has a `revision` (an opaque string that changes on every
write) in the read that shows it. The write that edits it sends that `revision` back (body field and
`If-Match`). When it is not the record's current one the answer is `409` `aborted` with reason
`stale_revision` (the stable code `oversight_stale_revision`), nothing is written, and the screen reloads the record and asks the person to decide
again. A write that sends no `revision` is applied to whatever is current (the demo adapter and the
old callers do this). Revisions today: standards (`saveStandardChange`), the brand draft
(`saveBrandDraft`, `publishBrand`), the sign-in policy (`saveSignInPolicy`), an evidence item
(`decideEvidence`), a case (`issueCaseStep`), an academy's visit plan (`planInspection`), an appeal
(`scheduleAppealHearing`), a visit's task list (`setVisitTask`) and the academy's badge
(`saveAcademyBadge`).

### 7.6 Cancellation

Every call takes `options?: { signal }` as its second argument. The browser aborts the request;
the server treats a connection that closed before the write committed as not committed (best
effort: a write that already committed is replayed from its key, 7.4). A read abandoned by a
screen that left is simply dropped.

### 7.7 Retries

**One owner per failure.** The HTTP transport (`src/http/transport.ts`) retries a **read** (`GET`) and nothing else:
once by default (`retry.retries`, at most twice) on `502`, `503`, `504`, a network failure (offline, DNS, reset) and a
timeout, after a backoff of 300 ms doubling to 4 s with jitter. A `Retry-After` on such an answer replaces the backoff
when it is 5 seconds or less; a longer one is not slept, the error carries `retryAfterSeconds` and is final. It never
retries a **write** by itself: the person presses again, and the intent's key makes that safe (7.4). A `429` is never
retried (the person is shown the wait), nor is any `4xx`, a `500` or an `aborted` answer.

An error the transport owned (retried until its limit, or refused for a long `Retry-After`) is marked `retryHandled` and
carries `attempts`, and `isRetryableError`, the rule behind react-query's `retry` in `react/hooks.ts`, refuses it. So a
failing read is sent `1 + retries` times in all (twice by default), never `(1 + retries) x 3`. What the transport did not
retry is still react-query's rule (twice, on `unavailable` and `aborted`): a read that is not a `GET`, an `aborted`
answer, and any call through an adapter that has no transport retry (the fixture, or `retry: false`). A cancelled call
(`CancelledError`) is never retried by either.

### 7.8 Session, sign-in and step-up

The official's session, every way of starting one and the second proof some writes ask for. **Officials
never use passwords** (owner decision, 16 November 2026; ADR 0057): an authority signs in with its own
single sign-on where it connected one (then it is required), otherwise with a passkey, with a second
factor unless the provider proved one, and with a step-up before a named record or an approval. An
e-mailed link or code only enrols or recovers a passkey, on the Academorix sign-in host
(`auth.academorix.com`); it never opens an authority host. A realm session never mints a JWT, and the
authority principal has no tenant. The contract is `src/contracts/auth.ts` (types, `SESSION_DEFAULTS`) and the calls added to the SESSION
domain; the fixture is `src/fixture/auth.ts`, `auth-data.ts` and `runtime.ts`; the tests are
`contract.session-auth.test.ts` and the `contract.signin-*.test.ts`, `contract.invitations.test.ts`,
`contract.stepup.test.ts`, `contract.portal-session.test.ts` files beside it.

#### 7.8.1 The session cookie and its lifetimes

- The session is one **host-only** cookie (no `Domain` attribute), `Secure`, `HttpOnly`,
  `SameSite=Lax`, `Path=/`, named `__Host-amx_session` on a real host (`__Host-oversight` is the mock
  server's; a `__Host-` cookie cannot be set by a sibling host). The Worker of the host sets it and turns it
  into `Authorization: Bearer` on `/api` (section 11). It holds an opaque id; the server keeps the session. No script reads it and no request
  carries a token, an authority id or a role (section 1, rule 1).
- **Idle lifetime** (default **30 minutes**) and **absolute lifetime** (default **12 hours**) are
  the authority's sign-in policy (`SignInPolicy.session.idleMinutes` and `.absoluteHours`; one mapping,
  `lifetimesOf`, turns a policy into the lifetimes of `SessionAuth`). On a real server **any request touches
  the realm's idle timer, at most once a minute**, and there is no keep-alive call. The demo keeps its own
  rule so the states can be shown: the idle end moves on every successful **write** (and on the demo's
  `extendSession`, which the HTTP adapter does not map) and **never** on a read, so a screen that polls cannot
  keep a demo session open. It never moves past the absolute end, which never
  moves. A session that ends answers `401` on the next call (7.2): `unauthenticated` with reason
  `session_expired` (absolute end), `session_idle` (idle end) or `session_revoked` (ended from
  another device or by "sign out everywhere"). A person who signed out, or who never signed in, gets
  `unauthenticated` with no reason. **A 401 on any call means signed out**: the app shows sign-in in
  place and opens the page again after (`isUnauthenticated`, `sessionEndReason`).
- `getSession().auth` carries the lifetimes as times of the **server's clock** (`serverNow` is that
  clock when the answer was made), so a countdown is `expiresAt - (device clock + (serverNow -
  device clock at receipt))` and a wrong device clock changes nothing (`useSessionExpiry`). The
  contract has no timer and no keep-alive call: the warning is drawn from the countdown (2 minutes before
  the end), and a person acting is a request like any other (the realm touches its idle timer, 7.8.1).
- **Step-up window** (default **10 minutes**): `authLevel` is `elevated` and `stepUpUntil` is the
  time the last proof counts until while it counts; otherwise `standard` and `null`. A sign-in
  counts as the first proof. 7.8.5 lists what asks for one.
- **CSRF**: the `SameSite=Lax` cookie plus a required `X-Oversight-Request: 1` header on every
  call that is not a `GET` (a cross-site form cannot set a custom header, and a cross-origin script
  needs a CORS preflight the server refuses). A write without the header is `403
  permission_denied` with reason `csrf`. The server also checks `Origin` against the host when the
  browser sends it.
- **Rate limits**: sign-in endpoints (`beginSignIn`, `completeSignIn`, `beginPasskeyAuthentication`,
  `finishPasskeyAuthentication`, `beginPortalSignIn`, `completePortalSignIn`) **10 a minute per
  address**: the 11th is `429 resource_exhausted` with reason `sign_in_rate_limit` and
  `Retry-After`. Second factor and e-mailed codes: **5 wrong attempts, then the account locks for 15
  minutes** (7.8.3).

#### 7.8.2 Signing in: the steps

A sign-in is a conversation between the page and the identity provider, each call answering the next **step**
(`AuthStep`, a union on `step`). The half-done sign-in is a `state` (opaque, single use, dropped
after **10 minutes**); no cookie exists until a step says `signed_in`.

**The conversation is provider-side.** On a real server it happens on the Academorix sign-in host, not on
the authority's: the page only redirects the browser to `auth.academorix.com` with `return=<host>`,
`state` and the PKCE `code_challenge` (`buildSignInRedirect({ host, returnTo })`, `src/http/signin-redirect.ts`;
RFC 7636 S256, pure and tested), which draws the authority's branded page from `getSignInContext`
(7.8.7), asks for single sign-on or a passkey and the second factor, calls identity's `/identity/realm-host/authorize`
(`{ host, codeChallenge }`) and sends the browser back with a one-time code. The host's Worker calls
`/identity/realm-host/exchange` (`{ host, code, codeVerifier }`) and sets the host-only `__Host-` cookie; the
verifier never leaves the Worker. After a single sign-on provider the browser lands on
`auth.academorix.com/sso/complete#code=...` (a fragment; also `#error=` and `#test=`, 10.3). The calls of this
table (`beginSignIn`, `completeSignIn`, `beginPasskeyAuthentication`, `finishPasskeyAuthentication`,
`submitSecondFactor`, `beginPasskeyRegistration`, `finishPasskeyRegistration`, `listMyPasskeys`,
`removePasskey`, `beginStepUp`, `requestNewInvitation`, `beginPortalSignIn`, `completePortalSignIn`, and the demo's
`startSignIn` and `startEmailSignIn`) are marked `providerSide: true` in the route table: **the fixture keeps
simulating the identity provider for the demo; the HTTP adapter maps none of them to a request** (a call rejects
`NotAvailableError("provider-side")`, nothing is sent) and exposes `buildSignInRedirect` instead
(`OversightApi.buildSignInRedirect`, `null` on the fixture adapter).

| `step` | Carries | Means | The page |
| --- | --- | --- | --- |
| `redirect` | `state`, `url`, `provider`, `expiresAt` | go to the authority's sign-in provider; it returns to `/auth/callback?state=&code=` (or `&error=`) | navigates to `url` |
| `passkey` | `state`, WebAuthn request `options` | ask the browser for a passkey | `navigator.credentials.get`, then `finishPasskeyAuthentication` |
| `code` | `state`, masked `sentTo`, `codeLength`, `expiresAt`, `attemptsLeft`, `wrong?` | a code was sent to the address **to enrol or recover a passkey** (never to sign in) | the code field, then `completeSignIn({ state, code })` answers `passkey_enrolled` |
| `passkey_enrolled` | `returnTo?` | the code was right and a passkey is saved; **no session exists** | goes on to `beginPasskeyAuthentication`: the passkey is the way in |
| `second_factor_required` | `state`, `codeLength`, `attemptsLeft`, `wrong?` | the provider knows the person; a second factor is still needed | the code field, then `submitSecondFactor` |
| `signed_in` | `returnTo?` | the cookie was set | opens `returnTo` (a path of this app; anything else is dropped by the server) |
| `locked` | `until`, `reason` | `too_many_attempts` or `admin`; nothing works until `until` | the locked page with the time |
| `invitation_expired` | `expiredOn`, authority | the link ran out | offers `requestNewInvitation` |
| `invitation_used` | | the link was used | says so, offers sign-in |
| `unknown_host` | `host` | no authority serves this host | the unknown-host page |
| `not_an_official` | masked `account` | the provider signed the person in, but no official is that account | "this account has no access", who to ask |
| `sso_failed` | `reference` | the provider's answer did not check out (wrong or used `state`, refused, `?error=`) | "We couldn't sign you in" with the reference |
| `passkey_failed` | `reference` | the passkey was not recognised or answered another challenge | the same, for a passkey |
| `session_expired` | `cause` | `sign_in_timed_out` (a `state` ran out), or the session ended (`idle`, `absolute`, `revoked`) | "Your session ended", sign in again |

Refusals are **answers (200), never errors and never `unauthenticated`**: `401` means signed out
(7.8.1) and a person who was refused was never signed in. A `401` reason maps to a `session_expired`
step in the app (`session_idle` to `idle`, `session_expired` to `absolute`, `session_revoked` to
`revoked`). An address nobody uses answers like one somebody does (`code` and `passkey` steps with no
credential named); the mistake shows only at the end. `beginSignIn` on a host no authority serves is
`unknown_host`.

Methods: **`sso | passkey` only** (`AuthMethod`). `sso` is the authority's own provider (SAML or OIDC, picked
by `provider` from `profile.signInMethods`; with an accepted invitation, `invitation` binds the sign-in to
it, 7.8.4) and `passkey` is an official who registered one. There is **no password, no code and no
invitation way of opening a session**: `beginSignIn` with any other `method` is `invalid_argument` (field
`method`). A person who lost their passkey asks `beginSignIn({ method: "passkey", email, recover: true })`: a
code is sent to the address (`code` step) that **enrols a new passkey on the sign-in host** and answers
`passkey_enrolled`; opening the host is then a separate step with that passkey. A second factor is asked
when the provider or the authority's policy needs it (a passkey with user verification counts as one). The
`sso` callback checks `state`, `nonce` and the signature of the provider's answer; the fixture only checks
that the code is the one its identity provider gave.

#### 7.8.3 Second factor, locks and rate limits

`attemptsLeft` starts at 5 and counts down on every wrong code, the e-mailed code and a step-up code
alike (one counter per official). The 5th wrong code locks the account for **15 minutes** (`locked`
with `until`; one audit line, `locked_after_attempts`, naming the locked official); while locked a
right code is also refused and every new sign-in for the account answers `locked` with the same
`until`. When the lock ends the counter starts again. A code typed for an address nobody uses counts
on the sign-in itself and ends the same way, so the lock cannot be used to find out who exists.
Sign-in calls are limited to 10 a minute per address (7.8.1); an answer that is a refusal still counts.

#### 7.8.4 Invitations

`getInvitation(token)` (`POST /public/authority/invitations/lookup`, identity; the token in the body, never a path, ACA-2952 u5) is public and names nobody:
`state` (`open`, `expired`, `used` or `unknown`), and for the first two the authority, the role, the **domain**
of the invited address and when the link ends. The token is 256 bits and single use. `expired`, `used` and
`unknown` are states of the answer so the page can say so (a token nobody made is never a `404` that says
whether it exists). `acceptInvitation` (`POST /authority/invitations/accept`, idempotent, keyed; the invited
person's account on the sign-in host, not an authority session) records that the invitee accepted and answers
the first `AuthStep` of signing in with it: `redirect` for a colleague (the authority's own single sign-on,
bound to the invitation) or `code` for an outside reviewer (a code to the invited address that **enrols a
passkey**, 7.8.2). The invitation is **used** by the sign-in (or the enrolment) that completes, not by
accepting. `beginSignIn({ method: "sso", invitation })` continues the sign-in of an accepted invitation after a
reload (`failed_precondition`, reason `invitation_not_accepted`, before it was accepted). An administrator
invites with `inviteOfficial({ email, role, admin, reach, extraRoles })` (`POST /authority/invitations`): `reach`
is `{ allReach, officeIds, areaIds, sports }` (the whole authority, some offices, some areas or some sports, only
what `getReachOptions` offers the caller: a caller can give nothing wider than their own reach, and the whole
authority only when they hold it; `reachWireOf` / `reachSelectionOf` turn the form's `ReachSelection` (`all`,
`offices[]`, `areas[]`, `sports[]`) into that and back; a grant of offices together with areas has no selection and is
refused with `invalid_argument`, field `reach`) and `admin` only by an administrator; members are changed with
`updateOfficial` (`PATCH /authority/members/:userId`, with the `revision` the member's read carried: a stale one is
`aborted`, reason `stale_revision`) and removed with `removeOfficial` (`DELETE /authority/members/:userId`).
`resendInvitation` (`POST /authority/invitations/:officialId/resend`) sends an invitation's message again, at most
once in ten minutes (`resource_exhausted`, reason `resend_too_soon`, `Retry-After`; the row carries `can.resend`
and, while it is too soon, `resendAt`). Members are read through identity only (`listMembers`, a cursor page of
`AccessOfficial` with the server's `total`, narrowed by `state`, `source` (`invite`, `sso`, `scim`) and a word of the
name or address; `getMember`; `/authority/invitations`): the Oversight service keeps no copy of the member table
and reads the caller from `AuthData.authority`; `getAccess` composes the matrix, the chains and the attention row
(Oversight's) and no longer carries the members. The session's `can.administrator` is the identity service's
answer about the caller (`getAuthorityPrincipal().authority.admin`), so a screen reads it from the session. A suspended member does not sign in, and neither single sign-on, SCIM nor a sync
makes an administrator, changes one or lifts a suspension (10.3).
`requestNewInvitation` tells the inviter an expired link was asked for again (once; reasons
`invitation_open`, `invitation_used`, `already_requested`). An outside reviewer's access ends on the
date the invitation set (Settings, "Sign-in and directory": at most `outside.maxDays`).

#### 7.8.5 Step-up

A person who proved who they are again within the window (**10 minutes**, the authority's `SignInPolicy.stepUp.minutes`) is `elevated`. These calls
need it and answer `403 permission_denied`, reason `reauth_required` (the platform's own step-up code,
`step_up_required`, `services/platform/service-kit/step-up.ts`), with `details.fields: [{ field: "purpose", message }]`, **after** the session and the section checks and **before** the call's own
rules, while the session is `standard`. The table is `OVERSIGHT_STEP_UP`.

| Purpose | Calls | Asked when |
| --- | --- | --- |
| `named_record` | `getRequestView`, `openEvidenceDocument`, `openAcademyDocument`, `createRequest` | the authority's `stepUp.forRecords` is on |
| `approval` | `approveRequest`, `declineRequest`, `approvePackPublication`, `confirmAppealDecision`, `decideApproval` | `stepUp.forRecords` is on |
| `export_sensitive` | `recordAuditExport` | `stepUp.forRecords` is on |
| `security_setting` | `saveSignInPolicy`, `saveDirectoryConnection`, `changeDirectoryDomain`, `setProvisioning`, `beginPasskeyRegistration`, `removePasskey` | always |

(`requestExport` for a `sensitive` surface, `export_safeguarding` and `export_roles`, answers
`reauth_required` with purpose `export_sensitive` the same way while the step-up is stale, and the app
asks for the code and sends the same request again under the same intent; the route's `stepUp` stays
`null` because only some surfaces ask. A reveal of a masked audit value is asked for the same way when it
exists.) A step-up
takes **a second-factor code and nothing else**: `completeStepUp({ code })` is `POST /identity/me/step-up
{ code }` (identity) and answers `elevated` with `stepUpUntil` (the session says so from then on), `wrong_code`
with `attemptsLeft` or `locked`; the app then sends the original call again. A passkey is a way in, never a
step-up. `beginStepUp({ purpose })` is provider-side (the server has no begin: it only says the code's length and
the attempts left, and the fixture answers it for the demo).

#### 7.8.6 The academy portal's session

The portal has **no login of its own**. The owner (or an admin) of an academy signs in to the
**academy's own Academorix sign-in**; `beginPortalSignIn` answers `handoff` with that sign-in's
address, which comes back to `/auth/callback?state=&code=` with a hand-off the academy's identity
signed, carrying the **academy id and the role**. `completePortalSignIn` verifies it, checks the
academy reports to this authority (else `not_an_academy_owner`) and sets the portal's own cookie
(`__Host-oversight-portal`, host-only on the portal host, the lifetimes of 7.8.1). `PortalSession.via` is always
`academy_identity`. The portal session and the officials' session are separate: signing out of one
does not touch the other, and neither host ever sees the other's cookie.

#### 7.8.7 A host's sign-in context

`getSignInContext({ host })` (`GET /public/sign-in/context?host=`, tenancy, ADR 0056) is public and runs before
any session: the Academorix sign-in host asks it first to draw the authority's page, and so does the app's
sign-in screen. An authority's three addresses (officials, register, portal) and its verified custom domains
are `found`; anything else is `{ outcome: "unknown_host" }` with every other field `null` (never says which
hosts exist, a result and not a 404). The answer is **presentation-safe**: `realm` (`kind: "authority"`,
`name`, `shortName`, `surface`), `brand` (`accent`, `logoUrl`, `logoDarkUrl`, all `null` until the authority
publishes its brand), `copy` (`heading`, `welcome`), `languages` and `defaultLocale`, `methods` (`allowed`,
`required`, the single sign-on buttons `sso: [{ key, label, protocol }]`; never a password, an issuer, an
address or a secret), `discovery`, `legal`, `environment` and the cleaned `host`. It carries **no
jurisdiction profile**: the floor, the appeal windows, the fine schedule, where the Assistant processes, the
areas, offices and emergency numbers stay behind the session (`getSession().profile`), and the public register
and portal carry their own public part (`RegisterContext.profile`). The app reads the host from the page it is
served on (`window.location.host`), never from what a visitor types. Every other call on an unknown host
answers `unknown_host` too where it has a step to say it.

#### 7.8.8 Reasons of the session domain

| Code | `reason` | On | Means |
| --- | --- | --- | --- |
| `unauthenticated` | (none) | any call | no session, or the person signed out |
| `unauthenticated` | `session_expired` | any call | the absolute lifetime ended |
| `unauthenticated` | `session_idle` | any call | the idle lifetime ended |
| `unauthenticated` | `session_revoked` | any call | ended from another device, or by "sign out everywhere" |
| `permission_denied` | `reauth_required` (`step_up_required`) | the calls of 7.8.5 | the last step-up is older than the window; `details[purpose]` says why |
| `failed_precondition` | `second_factor_required` (`realm_second_factor_required`) | any call but the personal ones | the authority requires a second factor and the session has none yet; only the principal, the caller's own sessions and passkeys and the step-up answer until a step-up |
| `not_found` | (none; `principal_not_allowed`, `authority_principal_required`) | any call | an authority session on a non-authority endpoint, a non-official on an Oversight endpoint: the plain "not found", never said why |
| `failed_precondition` | `state_expired` | `submitSecondFactor`, `finishPasskeyRegistration` | the half-done step is unknown, used, for another person, or older than 10 minutes |
| `failed_precondition` | `invitation_not_accepted` | `beginSignIn` (invitation) | accept it first |
| `failed_precondition` | `invitation_open`, `invitation_used`, `already_requested` | `requestNewInvitation` | see 7.8.4 |
| `failed_precondition` | `passkey_exists`, `passkey_limit` | `finishPasskeyRegistration` | the credential is already added; 10 at most |
| `resource_exhausted` | `sign_in_rate_limit` | the sign-in endpoints | more than 10 a minute from one address; `Retry-After` says when |
| `permission_denied` | `csrf` | any write | the `X-Oversight-Request` header is missing or `Origin` is another host |
| `permission_denied` | `beta_code_required` | the sign-in calls | the beta's gate is closed (ONBOARDING) |
| `not_found` | (none) | `getInvitation`, `acceptInvitation`, `requestNewInvitation`, `revokeSession`, `removePasskey` | no such token, session or passkey for the caller |
| `invalid_argument` | (fields `method`, `provider`, `email`, `code`, `invitation`, `purpose`, `name`, `credential`) | the calls above | the field says what to fix |

### 7.9 The route table, the generated files and the mock server

`packages/oversight/api/src/core/http/routes.ts` (`OVERSIGHT_ROUTES`) has one `RouteSpec` per call and is the
source of truth for how the call travels. The HTTP adapter builds its request from it, the service's handlers
mirror it, the section 4 tables and the OpenAPI file are generated from it, and `src/contract.spec-drift.test.ts`
fails when it disagrees with the contract or a generated file is stale (`gen:spec`, section 4).

| Field | Meaning |
| --- | --- |
| `verb`, `path` | `GET`, `POST`, `PUT`, `PATCH` or `DELETE`, and the path with `:name` parameters; every name is a field of the call's input. A static segment beats a parameter (`/oversight/academies/compare` before `/oversight/academies/:academyId`). Paths are kebab-case; roots: `/oversight/...` (officials; Oversight's own data), `/portal/...` and `/academy/...` (the academy's session), `/register/...` (public), and the sign-in session's own `/public/...` (before a session), `/authority/...` (members, invitations, single sign-on, the sign-in policy, security events) and `/identity/...` (the principal, step-up) |
| `service` | which service owns the route: `oversight` (`services/oversight`, Oversight's own data), `identity` or `tenancy` (the sign-in session's: the authority principal, members, invitations and single sign-on are identity's; the realm registry, the public sign-in context and the authority's sign-in policy are tenancy's). The generated OpenAPI tags the latter `service:identity` / `service:tenancy`; `services/oversight` implements only the `oversight` ones, and the adapter calls all of them through one base path |
| `providerSide` | the call is the sign-in conversation of the identity provider (7.8.2): the fixture plays it for the demo, the HTTP adapter rejects it with `NotAvailableError("provider-side")` and exposes `buildSignInRedirect` instead |
| `pathParams`, `query`, `body` | where each field of the input travels: the path; the query string (`GET`, an array repeated); the JSON body (`"whole"` when the input is a union: `askAssistant`). `idempotencyKey` is the `Idempotency-Key` header, never a body field; `revision` stays in the body and may come as `If-Match` (7.5) |
| `headers` | `X-Oversight-Request` on every call that is not a `GET` (7.8.1), `Idempotency-Key` on every write, `If-Match` on an edit that carries a `revision` |
| `level`, `levels`, `who`, `note` | the Level, Who and Notes columns of section 4 (`level` is the highest letter of `levels`) |
| `session` | `none` (public), `official` (`__Host-oversight`), `portal` (`__Host-oversight-portal`, also the academy side) or `either` (the files service) |
| `idempotent`, `stepUp` | the call carries a key and replays (7.4); the step-up purpose of `OVERSIGHT_STEP_UP` (7.8.5) |
| `success`, `async`, `governed` | `200`, `201` (the answer is the record just made), `202` with `async` (a job to poll: exports, Assistant runs, provisioning, boundary import) or `204` (no body). A `governed` write may answer `202` with a `PendingApprovalAnswer` instead (section 9) |
| `deprecated`, `demoOnly` | the contract's `@deprecated`; `demoOnly` is a demo stand-in `services/oversight` does not implement (`extendSession`, `runProvisioningSync`) |

A read is a `GET` except the calls in `OVERSIGHT_READ_EXCEPTIONS` (sign-in conversation steps, keep-alives, two reads
whose input is a polygon or a list of gaps), each with its reason. `errorToWire(error)` is the one mapping from an
`ApiError` to status, headers and the platform's error body (the inverse of `apiErrorFromWire`): the status is
Encore's for the family (`STATUS_OF_FAMILY`: `failed_precondition` is `400`, `aborted` `409`, never `412`).

The **mock server** (`src/http/mock-server.ts`) is the fixture behind a route-driven handler: `handleRequest({ verb, path,
query, headers, body })` answers `{ status, headers, body }` by matching the route, assembling the input from the
places above (a query is read back into its type with the generated schemas), applying the CSRF header, the session
cookie (`Set-Cookie` after a sign-in, cleared by a sign-out or an ended session), `Idempotency-Key` (with
`Idempotency-Replayed`, and `failed_precondition` `idempotency_key_reused` for a key sent with another body), `If-Match`, `Retry-After`
and `202` for a held write, then calling the fixture. `createMockFetch()` wraps it as a `fetch` with a cookie jar.
The adapter's tests run against it; the service's handlers answer the same way. It simulates one world (the
fixture's), not many sessions, and no rate limit of its own beyond the fixture's: a test asks for any failure with
`inject(method, error)`.

#### The HTTP adapter

`src/http/adapter.ts` (`createHttpOversightApi`) builds every call of `OVERSIGHT_METHOD_DOMAINS` from its `RouteSpec`; there
is no hand-written body per call. `buildRequest(method, input)` reads the route: `pathFor` fills the path, the `query`
fields go in the query string (an array is repeated, a `Date` is its ISO string, a boolean `true` or `false`, a number its
decimal text, `undefined` and `null` are skipped: `encodeQuery`), the `body` fields go in the JSON body (the whole input for
a union), `idempotencyKey` becomes the `Idempotency-Key` header (never a body field) and `revision` also becomes `If-Match`
on a route that lists it. The transport adds `X-Request-Id`, `Accept-Language` and, on every call that is not a `GET`,
`X-Oversight-Request: 1`. Domain grouping is unchanged, so `composeOversightApi` keeps working.

| Behaviour | |
| --- | --- |
| Session | the browser's: `credentials: "include"` and nothing else. The adapter never reads, stores or sends a token, never touches `document.cookie`, and puts no cookie, request id or CSRF header on a signed object-store URL |
| Answers | `2xx` is the body; `204` is `undefined`; `202` is the body (a job to poll, or a `PendingApprovalAnswer`: a governed route answering `202` with anything else is refused as `unavailable` / `bad_response`); a body that is not JSON on a `2xx` is `unavailable` / `bad_response`; every failure goes through `apiErrorFromWire`, with the client's request id added when the server sent none |
| `demo` | `null`. The calls the server does not have (`demoOnly`: `extendSession`, the SCIM push) reject with `NotAvailableError` and sends nothing |
| Timeout, abort | each attempt has `timeoutMs` (default 30 s): a timeout is the typed network error (`unavailable`, `kind: "network"`); the caller's `signal` rejects with `CancelledError` (7.6) |
| Retries | 7.7 |
| A 401 | the call rejects with the `ApiError` and `onUnauthenticated(reason)` is called, once for a burst of 401s (those less than 2 s apart), with the 401's `session_expired`, `session_idle` or `session_revoked`. Not for a public route or the session probes (`getSession`, `getPortalSession`), whose 401 is their own answer. The app refreshes the session query and the sign-in shows in place |
| Polled jobs | `getExport` keeps the last answer and its `ETag` (the header, else the job's `etag`) per export and sends `If-None-Match`; a `304` answers the kept job. The kept answers are dropped by a sign-out |
| Bytes | not calls: `uploadBytes` and `fetchDownload` (`src/core/transfer.ts`) speak to the signed URL of the object store with `XMLHttpRequest` (progress and abort of a `PUT` in a browser) or `fetch`, parts and resume included, and send only the ticket's headers |
| `strict` | refuses an input field the route has no place for (on in tests and in development) instead of dropping it |

Configuration of the app (`apps/oversight/oversight/src/functions/backend.function.ts`, read when the app is built):

| Variable | Meaning |
| --- | --- |
| `VITE_OVERSIGHT_DATA` | `fixture` (default): the demo on sample data, the fixture adapter loaded by a dynamic import; `http`: the real server for every call and **no fixture code in the build** (`check-no-fixtures --dist` fails a build that holds any) |
| `VITE_OVERSIGHT_API_URL` | the API's base, default `/api` (the page's host proxies it, so the cookie is first-party) |
| `VITE_OVERSIGHT_MOCK=1` | development only, with `VITE_OVERSIGHT_DATA=http`: the page serves the mock server (the fixture behind this protocol) instead of a network, to try the HTTP adapter in a browser without a backend. Not the production path; the session lives in memory, so a page reload signs out |

**Tests.** `http.transport.test.ts` (headers per verb, request id, retries and who owns them, `Retry-After`, timeout, abort,
the 401 callback, the status map, `202`, `204`, `304`, the query table), `http.adapter.test.ts` (what a call sends, the
demo's call, `If-Match`, a held write, a cancelled write that does not commit, the polled job), `http.transfer.test.ts`
(signed `PUT` with progress and abort, resumable parts, signed download, against a local server) and
`http.parity.test.ts`: every call of the contract through the adapter and the mock server, compared with the same call made
directly on an identical fixture world (every call the server has answers the same value as the fixture; the ones not driven are
the `demoOnly` ones, `extendSession` and `runProvisioningSync`, which the adapter rejects by design, and the sign-in conversation).


## 8. Files and exports

No call of the contract carries bytes. Files travel to and from an object store through signed URLs;
every write that takes a file names it by `fileId`. The client side is `src/core/transfer.ts`
(`uploadBytes`, `fetchDownload`) and `src/react/files.ts`; the tests are `contract.files.test.ts`.

### 8.1 Upload protocol (FILES, `VITE_OVERSIGHT_DATA_FILES`)

| Method | Route | Write | Notes |
| --- | --- | --- | --- |
| `createUpload({ purpose, fileName, contentType, size, sha256, tags? })` | `POST /oversight/uploads` | yes | answers `UploadTicket { uploadId, url, method: "PUT", headers, expiresAt, maxSize, resumeFrom? }`. Checks the declared metadata against the purpose's limits. Replays on its key; a new intent for the very same file (purpose, name, type, size, checksum) of the same person answers the same `uploadId` with `resumeFrom` |
| `completeUpload({ uploadId })` | `POST /oversight/uploads/:uploadId/complete` | yes | verifies size and SHA-256, starts the scan, answers `FileRef { fileId, name, size, contentType, sha256, purpose, scanState, reason? }` (`scanState` `pending`, `clean` or `rejected`). A refused file is a success with `scanState: "rejected"` |
| `getFile({ fileId })` | `GET /oversight/files/:fileId` | no | the `FileRef` as it is now (poll while `pending`) |
| `createDownload({ fileId })` | `POST /oversight/files/:fileId/downloads` | yes | signed `GET` URL, **5 minutes**, never a public URL; `failed_precondition` `not_clean` for a file that is pending or rejected |
| `createPreview({ fileId })` | `POST /oversight/files/:fileId/previews` | yes | signed `GET` URL to draw a brand image (`PREVIEW_PURPOSES`: `brand_logo_light`, `brand_logo_dark`, `brand_tab_icon`), **1 minute**, **not recorded as a download** and not in the audit log; `failed_precondition` `not_previewable` for any other purpose, `not_clean` while pending or rejected |
| `deleteFile({ fileId })` | `DELETE /oversight/files/:fileId` | yes | the uploader's own file; `failed_precondition` `file_in_use` while a record refers to it |

**Preview or download (decision).** Drawing the brand's own image (the logo editor's preview, the email and the report
letterhead) is not an opening of a file, so it must not write a download line. It is a call of its own, `createPreview`,
limited to the three brand-image purposes: that mark is the authority's own, and shown on its public sign-in page once
the brand is published, so a short-lived link to it reveals nothing the page does not already show. Everything else
(documents, photos of a facility, appeals, imports) has no preview and is opened through `createDownload`, which the
server records. A preview is a POST, not a GET read, for the same reason every signed link is: its answer is withheld
from the mutation cache (`WITHHELD_CALLS`) and a read would sit in the query cache. The link lasts 60 seconds, the page
turns the bytes into a blob at once and drops the link, and the object store serves it inline with `nosniff` (an SVG with a
`sandbox` content-security policy, so no script in it runs).

The client PUTs the bytes to `ticket.url` with `ticket.headers` (the `Content-Type` is the declared one).
The object store is not the API: it answers `200`/`201` (complete), `308` with `Range: bytes=0-N` (a
resumable upload still incomplete), `403` with the platform's error body (`reason` `expired` after the 15
minutes, `bad_signature`), `400` with it (`unsupported_type`, `too_large`, `bad_range`). The
client maps them with `apiErrorFromWire`, so a screen sees the same `ApiError`s.

**Resumable uploads.** A file of **5 MiB or more** goes in parts of 4 MiB: each a `PUT` with
`Content-Range: bytes <from>-<to>/<size>`. A `PUT` of no bytes with `Content-Range: bytes */<size>` asks how
much the store holds (`308` with `Range`). The client starts from `ticket.resumeFrom`, else from that
answer. A cancelled or failed attempt costs the part in flight.

**Limits per purpose** (`UPLOAD_LIMITS`; the fixture enforces the same table):

| Purpose | Who uploads | Types | Largest | Notes |
| --- | --- | --- | --- | --- |
| `brand_logo_light`, `brand_logo_dark`, `brand_tab_icon` | `can.manageSettings` | SVG, PNG | 2 MB | an image with script in it is `unsafe_content` |
| `evidence_document` | the academy's owner or admin | PDF, JPEG, PNG | 20 MiB | |
| `appeal_document` | `can.issueCaseSteps` | PDF, JPEG, PNG | 20 MiB | at most 5 per appeal |
| `visit_photo` | an inspector (`can.conductInspections`), or the academy for a finding | JPEG, PNG, HEIC | 12 MiB | facility only |
| `quick_note_photo` | an inspector | JPEG, PNG, HEIC | 12 MiB | facility only |
| `boundary_import` | `can.manageSettings` | ZIP, GeoJSON, JSON | 50 MiB | read for real when GeoJSON (the features are the shapes) |
| `portal_import` | the portal's owner | CSV | 5 MiB | the header is read: a column that could hold a name refuses the report whole |

The name's ending and the declared type must agree; `application/octet-stream` is never accepted.

**Photos keep no position or device trail.** Every photo purpose (`visit_photo`, `quick_note_photo`, and the visit's entrance, new sign, closed gate, closure evidence and answer evidence photos) is stored and served ONLY as a derivative with all EXIF and GPS metadata removed (position, device, serial and time tags; the orientation is applied to the pixels first); the original is dropped as soon as the derivative exists, and no other copy is kept. The time a photo was taken is the stamp's server time, not the file's. A real scan (no person in a photo) gates acceptance before go-live (A13); the fixture's "no person" check is a file-name and tag test only.

**Refusals.** At `createUpload`: `invalid_argument` with reason `too_large` (field `size`),
`unsupported_type` (field `contentType`), `unknown_purpose`; `permission_denied`; `resource_exhausted`
`too_many_uploads` (20 open uploads per person, `Retry-After`). At `completeUpload`:
`failed_precondition` with reason `no_bytes`, `size_mismatch`, `checksum_mismatch`, `expired`. In the scan:
`photo_refused` (a facility photo whose name or tags mark a person: the rule is facility-only, never a
person), `unsafe_content`, `malware_found`. A write that takes a file answers `not_found` for a file that is
not the caller's, `invalid_argument` with reason `wrong_purpose` or the scan's reason at the field,
`failed_precondition` `scan_pending` while the scan has not answered.

**Lifetimes.** Upload URL **15 minutes**; download URL **5 minutes**; a scan takes seconds (fixture:
1.5 s on its clock). **Rate limits** (server): `createUpload` 60 an hour per official, 20 open at once.

**Writes that take a file** (all additive; the name fields stay and are deprecated): `saveBrandDraft`
(`logo.<slot>.fileId`), `inspectBoundaryFile` and `importBoundaries` (`fileId`), `fileAppeal`
(`documentFileIds`), `answerChecklistItem` and `recordFinding` (`photoFileIds`), `saveQuickNote` (`photoFileId`),
`sendAcademyRequirement` (`fileId`), `replyToFinding` (`files[].fileId`), `submitPortalReport` (`importFileId`).

**Photos of a visit.** The scan of the upload is the check that no person is in a photo (`photo_refused`): the
separate name-only calls `checkVisitPhoto` and `checkFindingPhoto` were removed (nothing used them; the app never
called them). A visit's reads give one object per photo, `ChecklistItem.photoList` and `VisitFinding.photoList`
(`{ name, fileId?, state }`, `state` the scan of the file: `clean`, or `pending` / `rejected` when the server scans it
again later; a name a device recorded with no file is `clean` with no `fileId`). The old reads `photos` (names, the
files' last, by position) and `photoFileIds` were removed with them, so a client sends a photo back by id
(`photoFileIds`) or name (`photos`) from the object, never by the order of two lists.

**What the fixture fakes.** The object store is in memory (`fixture-object:` URLs, reached by `uploadBytes`
without a network); after a page reload a file's record stays and its bytes are gone. The scan is
deterministic (script in an SVG, the standard anti-virus test string, a name or tag marking a person).

### 8.2 Export jobs (EXPORTS, `VITE_OVERSIGHT_DATA_EXPORTS`)

Every export of a list or figure screen and every report of the catalogue can be made by the server
as a file. The file is built from the very rows the screen shows, after the same cut to the caller's
reach and the same suppression, so it can never hold more than the screen: a cut count is the words
"Fewer than 6" (the authority's floor) in the file, never a number, and no file holds a reference to a
child. `recordReportExport` (a file made on the device) is **deprecated**; the app no longer calls it (every export is `requestExport`).

| Method | Route | Write | Notes |
| --- | --- | --- | --- |
| `requestExport({ surface, format, filters?, columns?, language? })` | `POST /oversight/exports` | yes | `surface` is one of `EXPORT_SURFACE_IDS` (`export_register`, `export_overview`, `export_national`, `export_compare`, `export_corrective`, `export_safeguarding`, `export_rulebook`, `export_roles`, `export_approvals`, `export_bands`) or the id of a catalogue report. `format` is `csv`, `xlsx` or `pdf` among the ones the surface is made in (the surfaces: CSV and PDF; a report: its card's `formats`). `filters` keys are the surface's (`EXPORT_SURFACES[surface].filters`), `columns` are picked from its `columns` in the order given. Answers `ExportJob { exportId, surface, format, state, reason?, requestedAt, suppression, file?, expiresAt?, etag, retryAfterSeconds? }`. Idempotent per intent, written to the exports log and the audit log (`kind: export`, `exported_report`) |
| `getExport({ exportId })` | `GET /oversight/exports/:exportId` | no | the job as it is now; **poll it**: the answer carries `etag` (the HTTP adapter sends `ETag` and may ask `If-None-Match`, answered `304` while nothing changed) and, while `queued` or `running`, `retryAfterSeconds` (`Retry-After`): the client waits that long, then backs off (1 s, 2 s, 4 s, at most 10 s) |
| `createExportDownload({ exportId })` | `POST /oversight/exports/:exportId/downloads` | yes | a signed `GET` URL for a `ready` file, **5 minutes**, audited (`downloaded_export`). `failed_precondition` with reason `not_ready`, `expired`, `cancelled` or `failed` |
| `cancelExport({ exportId })` | `DELETE /oversight/exports/:exportId` | yes | stops a `queued` or `running` job (`cancelled`, audited `cancelled_export`); cancelling a cancelled job answers it again; any other state is `failed_precondition` `already_done` |
| `requestOpeningsExport({ linkId?, format })` | `POST /academy/shared/openings/export` | yes | the academy's own export of its log of openings (academy session, owner and admin): the whole log of the link, every line and not the few the page shows, as a job that `getExport`, `createExportDownload` and `cancelExport` answer for that academy only (those three take either session). `csv` only; adults only (the officials who opened, role, office, when, what kind of record, why), so nothing is cut and `suppression` is `null`; not in the authority's exports log. `unsupported_format`, `not_found` (a link that is not the academy's), `not_linked`, `too_many_exports` |
| `listReportExports()` (REPORTS) | `GET /oversight/reports/exports` | no | the one log: a job's line gains `exportId`, `state` and `expiresAt`; there is no second list (`listExports` is this call) |

**One figure, its own file.** A figure's menu exports that figure's own table, not the screen's whole file: the overview's
Scores by office (`export_overview_offices`: one row per office, its academies, scored, median and the seven ten-point bins; a
single office's figure sends `scope` of that office), Trend (`export_overview_trend`: the median score by month) and Bands
(`export_bands`) are surfaces of their own, and the three, like `export_overview`, take the page's `scope` and `period`. The
officials' list sends its own filters (`state`, `source`, `q` of `listMembers`) to `export_roles`, and the file holds every member
that matches, not the page shown. **A catalogue report** takes `scope` only (`REPORT_EXPORT_FILTERS`: the cases, participation
and map reports; an office or an area inside reach, `not_found` outside it, narrowing the reach before anything is counted;
`getReport` takes the same `scope`); a screen's other filters (a sport, an age band, a step, an owner, a word) narrow rows the
report does not hold, so the file is not narrowed by them and the screen says so. Any other key is `unknown_filter`.

**States.** `queued` then `running` then `ready` (or `failed` with a `reason`), or `cancelled`, and
`expired` once the 24 hours are over. The fixture's job waits 0.6 s, runs 1.4 s, on its clock.
**Retention** of a ready file: **24 hours**, then deleted (`expired`); the log line stays (kept 7
years). **Failure reasons:** `too_many_rows` (more than 100 000 rows: narrow the filters),
`storage_unavailable` (asking again is safe), `suppression_violation` (a server bug: the file would
have broken a privacy rule, so none was written).

**Refusals at the request.** `invalid_argument` with reason `unknown_surface`, `unsupported_format`,
`unknown_filter` (field `filters.<key>`), `unknown_column`, `unknown_language`; `permission_denied`
without `can.exportReports` or for another role's report; `not_found` for an academy of
`filters.academyIds` outside reach; `resource_exhausted` `too_many_exports` (5 open jobs per person,
`Retry-After`). **Step-up:** an export of a surface with `sensitive: true` (`export_safeguarding`,
`export_roles`) answers `permission_denied` with reason `reauth_required` and
`details: [{ field: "purpose", message: "export_sensitive" }]` while the last second-factor proof is older
than the window (and the authority's `stepUp.forRecords` is on); the app confirms (7.8.5) and sends the
same intent again. The fixture enforces it (`FixtureRuntime.requireStepUpFor`); the demo's default counts a
sign-in as fresh, `setDemoAuth({ stepUp: "stale" })` ages it. `export_contract` (the plan and contract
summary of Settings) is allowed to whoever may read the plan (`can.managePlan`), not only to
`can.exportReports`. **Signed links for documents the server holds.** `openEvidenceDocument` and
`openAcademyDocument` answer `fileId`, the stored file behind the opening; the app asks `createDownload({
fileId })` for the signed link (5 minutes, readable by the opener only, never cached, a new link per press)
and opens it in a new tab with `noopener`; an expired link is asked for again.

**The files.** CSV: UTF-8 with a byte-order mark, CRLF between rows, a cell that starts with `=`, `+`,
`-`, `@`, a tab or a return gets a leading quote (never read back as a formula), a heading row of
column names. Several tables (a report's figures and sections) are stacked, each under its own
heading line. XLSX: one sheet, text as inline strings (no formula can appear), numbers as numbers;
the fixture writes it in plain TypeScript (a zip with the store method), a real server may use a
library. PDF: the fixture writes a plain, valid PDF 1.4 of the same lines (ASCII only); the real
server draws the authority's letterhead and fonts. Column headings in the demo are English; the real
server writes them in `language`. **Rate limits** (server): `requestExport` 30 an hour per official, 5 open at once.

**What the fixture fakes.** The job's time, the bytes in memory (made again from the stored request
when a download finds them gone after a reload), the headings. It does not fake the cut: that is the
screens' own reads.

### 8.3 Sends and their delivery state (REPORTS domain)

A report schedule, a requirement reminder and an invitation each queue a message. The write that
sends it answers at once; what became of the message is a **delivery** on the record that sent it:
`Delivery { id, channel, state, at, reason?, attempts, to }` with `channel` `email`, `sms` or `in_app`,
`state` `queued`, `sent`, `failed` (the provider could not take it: asking again may work) or `bounced`
(the address refused it: correct the address), `to` an official, an academy or an address with its
middle hidden (`s•••@example`), never a child.

| Method | Route | Write | Notes |
| --- | --- | --- | --- |
| `listScheduledRuns({ scheduleId?, cursor?, limit? })` | `GET /oversight/reports/runs` | no | `Page<ScheduledRun { id, scheduleId, reportId, titleKey, format, trigger: "schedule" or "now", at, deliveries[] }>`, newest first; `can.exportReports` |
| `retryDelivery({ id })` | `POST /oversight/deliveries/:id/retry` | yes | asks again for a `failed` delivery: it is `queued` again and `attempts` goes up. `failed_precondition` with reason `not_failed` (queued or sent) or `hard_bounce` (not retried); `permission_denied` for a role that may not see the record; `not_found`; audited (`retried_delivery`) |

Where the deliveries show (all additive): `ScheduledReport.lastSend.deliveries`; `scheduleReport({ ..., sendNow: true })`
also sends the first copy at once (a run with `trigger: "now"`, audited `sent_scheduled_report` with the number of
recipients), and `sendReportNow({ scheduleId })` sends a schedule's report once more at any time (the same run; a role is
resolved to its officials at that moment, an address is shown masked); `updateReportSchedule` changes a schedule
on the revision it was read at (`ScheduledReport.revision`, `can.edit`) and recipients are a union
(`ReportRecipientInput`: an official, a role, or a shared mailbox at one of `ReportScheduleOptions.addressDomains`, never
an address that names a person); `RequirementEntity.reminded.deliveries` and the result of `remindRequirement` (`{ remindedOn,
deliveries }`, audited `sent_requirement_reminder`); `AccessOfficial.deliveries` on an invitation (the audit line
of an invitation is `invited_official`). A delivery moves on the server's clock: `queued`, then its outcome.

**What the fixture fakes.** A message is queued for 2 seconds of the fixture's clock, then it is `sent`, unless:
an invitation to an address whose local part holds `bounce` bounces (`mailbox_unknown`), one that holds `fail`
fails the first time (`provider_unavailable`) and goes on the retry; the reminder to one academy (Desert Falcons,
the sample academy configured as bounced) bounces; the sample history of the three sample schedules has one
failed delivery (`mailbox_full`) that a retry delivers. Nothing is sent anywhere.

### 8.4 Openings are writes

A call that logs that someone opened something is a write of `OVERSIGHT_WRITES`, never a read, so a cache,
a prefetch or the retry of a `GET` can never repeat an opening. Today: `openRequestView`
(`POST /oversight/requests/:requestId/openings`), `openEvidenceDocument` and `openAcademyDocument`
(`POST .../openings` of the item and the document). Each is idempotent per intent (a replay of the key
answers the first result and writes no second opening), audited, and asks a step-up (`named_record`,
`OVERSIGHT_STEP_UP`). `getRequestView` answers as before (it still writes the opening) and is
**deprecated**; `contract.openings.test.ts` fails when a call whose name starts with `open` is not a write.
A client never keeps the answer: every write of `WITHHELD_CALLS` (these openings, the API key secrets, signed links and
single-use sign-in handles) gives react-query's mutation cache nothing and a `gcTime` of 0; the answer reaches the screen in
`mutate`'s callbacks, from `mutateAsync` and in the hook's own `data`, which `reset()` and the screen's end drop;
`useOpenRequestView` is the hook.

### 8.5 Client helpers (`@academorix/oversight-api/react`)

A screen never runs the protocols above by hand; two hooks do, over pure functions tested without a DOM.

- `useOversightUpload(purpose)` returns `{ state, start(file, options?), cancel(), retry(), reset() }`. `state.phase` is
  `idle`, `hashing` (SHA-256 of the file, `crypto.subtle`), `creating` (`createUpload`), `uploading`
  (`state.progress { sent, total }`, resumable for 5 MiB and more), `completing`, `scanning` (polled every second while
  the file is `pending`), then `done` (`state.file`), `failed` (`state.reason`: the server's `reason` or `code`, or the
  scan's `photo_refused`, `unsafe_content`, `malware_found`, with the refused `FileRef` kept) or `cancelled`. `cancel()`
  aborts the part in flight through an `AbortSignal`; `retry()` sends the same file again under the same intent, so the
  ticket replays and a large file goes on where the store stopped (after `expired` it takes a new intent: the server
  answers the same upload with `resumeFrom`). The pure parts are `uploadReducer` and `runUpload(api, input, run)`.
- `useExportJob()` returns `{ state, start(input), cancel(cancelJob?), download(), retry(), reset() }`. `state.phase` is
  `idle`, `requesting`, `waiting` (queued or running), `ready`, `failed` (`state.reason` is the job's: `too_many_rows`, ...),
  `cancelled` or `expired`. It polls with the larger of the server's hint and a backoff of 1 s, 2 s, 4 s, 8 s, then 10 s
  (`pollDelayMs`); `download()` makes a signed link and answers the file's `Blob` (the screen saves it). `retry()` asks the
  same request under the same intent, so it never makes a second job. The pure parts are `exportReducer`, `runExport` and
  `downloadExport`.
- `uploadBytes` and `fetchDownload` (package root) are the only code that touches the network for bytes; the app never calls
  `fetch` or `XMLHttpRequest` (`scripts/check-no-fixtures.mjs`).

The HTTP adapter binds `createUpload`, `completeUpload`, `createDownload`, `requestExport` and the rest as ordinary calls;
`uploadBytes` and `fetchDownload` already speak to a real signed URL (`XMLHttpRequest` for the progress of a `PUT`, `fetch`
otherwise); only the fixture's own `fixture-object:` URLs are answered in memory. Nothing in a screen changes.


## 9. The approvals engine (ACCESS domain)

Today the four-eyes rule is enforced by each call on its own (a case step names a second approver and applies
at once; a request is approved by the official named at creation; a pack has its own two calls). The
engine makes one rule of it, so that **added approval chains govern real actions**: a governed write is not
applied when it is asked for. The types are in `contracts/approvals.ts`, the fixture in `fixture/approvals.ts`,
the tests in `contract.approvals.test.ts`.

### 9.1 What is governed

| Action (call) | `governs` | Built-in chain | Held when |
| --- | --- | --- | --- |
| `issueCaseStep` `notice` | `notice` | none | an added chain governs `notice` |
| `issueCaseStep` `warning` | `warning` | `warning` (only where the authority's law asks for a second person; one authority does, the other not) | always with governing on, where the chain has approvers |
| `issueCaseStep` `fine_reference` | `fine` | `fine_small` up to the threshold, `fine_large` over it (`fineReference.amountMinor`) | always with governing on |
| `issueCaseStep` `measure` (a pause on new members) | `measure` | `measure` | always with governing on |
| `issueCaseStep` `measure` of kind `suspension` | `suspension` | `suspension` | always with governing on |
| `issueCaseStep` `close` | `close_case` | none | an added chain governs `close_case` |
| `approveRequest` | `approve_request` | none (the request's own named approver stays the first approval) | an added chain governs `approve_request` |
| `saveStandardChange` | `change_standard` | none | an added chain governs `change_standard` |
| `requestPackPublication` | `publish_pack` | none (the `pack_publish` chain is the existing request and approve pair, `approvePackPublication`, and is not routed through the engine) | an added chain governs `publish_pack` |

An added chain governs one action (`AddApprovalChainInput.governs`; one chain per action, `already_governed`) and
**replaces** the built-in chain for it. A declined request is never held (`declineRequest` applies at once). A
sensitive export keeps its step-up (7.8.5) and is not governed by a chain yet. Calls that are not in the table
apply at once, as they always did.

A chain's first step is whoever **proposes** (the official who asks for the action); the steps after it **decide**,
in order, cut to `differentPeople - 1` (a chain that needs 3 different people has 2 approvals: for the six built-in
chains the last steps, for an added chain every step after the first). `listApprovalRules` returns the result.

### 9.2 The answer of a governed write

With governing on, a governed write checks everything it checks today (a bad request is still `invalid_argument`,
a closed case still `case_closed`), then does **not** apply. It answers `202 Accepted` with:

```json
{ "outcome": "pending_approval", "approvalId": "apr_0007", "approval": { "...": "the PendingAction as it now stands" } }
```

A client tells the two answers apart with `isPendingApproval(answer)` (package root) and never by field names. The same
`Idempotency-Key` replays the same `202`. The record the write was about is untouched: a case keeps its timeline, ladder,
measure and register line; a request stays `awaiting_approval`; a standard's draft and the pack's publication are as they
were. A case lists the waiting step in `pendingSteps` (`state: "pending_approval"`) and `can.issueStep` is false while one
waits; one approval waits on a record at a time (`approval_pending`).

### 9.3 State machine

| From | Event | To | Applied | Audit line |
| --- | --- | --- | --- | --- |
| (none) | a governed write by official X | `pending` (step 0 waiting) | no | `approval_requested` |
| `pending`, step i waiting | `decideApproval` approve by an official who fills step i, not X, not a step's earlier decider; step i is not the last | `pending`, step i+1 waiting | no | `approval_step_approved` |
| `pending`, last step waiting | `decideApproval` approve (same rules) | `approved` | once: `application.state` `applied`, or `not_applied` with `reason` when the record moved on (the ladder no longer allows the step) | `approval_step_approved`, then `approval_applied` (or `approval_not_applied`) |
| `pending` | `decideApproval` decline, with a reason of 20 to 500 characters | `declined` | no | `approval_declined` |
| `pending` | `withdrawApproval` by X | `withdrawn` | no | `approval_withdrawn` |
| `pending` | `expiresAt` passes (7 days after the request) with no decision | `expired` | no | `approval_expired` (written the next time a write looks; every read already answers `expired`) |
| `approved`, `declined`, `withdrawn`, `expired` | any decision or withdrawal | unchanged | no | none: `approval_closed` or `approval_expired` |

Rules that hold in every row:

- **Different people.** X (who asked) decides nothing; nobody decides two steps of one approval (`same_approver`). A step
  fills by role (`chairman`, `head_of_licensing`, ...), by `appeals_committee` (an official who sits on appeals) or by
  `second_approver` (an approver); a case's `secondApproverId` names the one official for step 0, who must fill its role.
  An official decides only inside their reach and section for the record (`not_your_step` otherwise).
- **Applied exactly once.** The action is applied by the decision that approves the last step, inside that call, with the
  official who asked as the actor and the checks of the original call run again against the record as it stands then (the
  `revision` of the original is not compared again). A replay of the decision's `Idempotency-Key` answers the first result;
  a second decision with a new key finds the approval closed. A concurrent decision loses to the first (`approval_closed`).
- **Revisions.** An approval has a `revision` that changes on every decision; `decideApproval` and `withdrawApproval` send it
  back (`If-Match`) and answer `aborted` `stale_revision` from an older view, as every edit-like write does (7.5).
- **Step-up.** `decideApproval` is in `OVERSIGHT_STEP_UP` (purpose `approval`, asked while `stepUp.forRecords` is on).
- **Visibility.** An approval is seen by the official who asked, by the officials who can decide any step of it inside their
  reach, and by `viewAccess`; any other id is `not_found`. `listApprovals` never lists an approval the caller may not see.
- **Audit.** Request, each decision and the application are lines of the audit log (`kind: decision`, the approval's id as
  the reference, the governed action as a parameter); none holds a name, a reason or a case's words.

### 9.4 Reasons

| Code | `reason` | When |
| --- | --- | --- |
| `failed_precondition` | `approval_pending` | an approval already waits on the case, request, standard or pack |
| `failed_precondition` | `same_approver` | the decider is the official who asked, or already decided another step |
| `failed_precondition` | `approval_closed` | the approval is approved, declined or withdrawn |
| `failed_precondition` | `approval_expired` | the approval's seven days ran out |
| `failed_precondition` | `approver_not_allowed` | a named second approver does not fill the first approving step (also a case step's existing rule) |
| `failed_precondition` | `already_governed` | `addApprovalChain` for an action another added chain governs |
| `permission_denied` | `not_your_step` | the caller does not fill the current step, or is outside its reach |
| `permission_denied` | `not_requester` | `withdrawApproval` by anyone but the official who asked |
| `invalid_argument` | `person_in_text` / field `reason` | a decision's reason holds a person's name, is under 20 characters to decline or over 500 |
| `aborted` | `stale_revision` | the approval changed since the view the decision was made from |

### 9.5 Turning governing on

`ApprovalRulesView.enforced` says whether governing is on for the authority. In production it is on. The fixture has it off
until the demo turns it on, so every flow of the shipped demo keeps applying at once: `FixtureOptions.approvalsEnforced`
(tests pass `true`) and the demo extension's `getDemoApprovals` / `setDemoApprovals` (the demo menu; "Reset demo data" puts it
back to the option's value). There is no such call on a real server. With governing off, `addApprovalChain` still stores a
chain with its `governs`, and `listApprovalRules` shows it with `governed: false`.

### 9.6 The screens of the engine

Built in `apps/oversight`: the inbox `/approvals` (the `approvals` section and `counts.approvals` of the session for the rail's
badge, kept fresh by the live feed's `approval.requested` and `count.changed` with counter `approvals`), the approval as a sheet
named in the address (`?sheet=approval&ref=<approvalId>`: steps, who decides next, who decided, the requester's words, expiry, the
result, the decision behind the step-up with the revision it opened on, the withdrawal), the "Sent for approval" result in the
sheets of the four governed calls (`isPendingApproval`), the case's waiting step and locked second step (`pendingSteps`,
`approval_pending` in words), the rules list and the `governs` choice in Settings, Approvals, and the demo menu's switch (the
fixture only). Approvals on lists: the record an approval waits on says so, so a list shows a "Waiting for approval" chip and a
page links to its own approval instead of the inbox: `CaseView.pendingApprovalId`, `RequestRow.pendingApprovalId` (so also
`RequestView.request` and `RequestEntity`) and `StandardView.pendingApprovalId` are the approval's id or `null`; `CaseRow.approvalPending`
and `RegisterRow.approvalPending` are flags only (a register row says it only to a role that opens cases and may see that
approval, never for a named record request, and never what it waits for). `listApprovals` takes `subjectKind` and `subjectId`
together to keep the approvals about one record, and its `counts.states` is every state's number in the chosen scope and subject,
whatever `state` narrows the list to (the numbers of the state tabs).

## 10. Operations: calls, keys, directory, imports, intake, portal appeals, Assistant runs, live data

The second production-completeness wave. Every call below is a contract call with typed results over
the fixture; when the real API arrives only the adapter is swapped. The fixture's tests are
`contract.call-desk`, `contract.api-keys`, `contract.directory`, `contract.boundary-import`,
`contract.applications`, `contract.portal-appeals`, `contract.assistant-runs` and `contract.live`
(`.test.ts`) and `react.live.test.ts`, each for both sample authorities. Everything the fixture keeps
for them is the demo state's `ops` field (`src/fixture/ops-state.ts`); "Reset demo data" clears it.

Clocks. The fixture moves all of this by its clock (`FixtureOptions.clock`, the device's by default), so
a test moves time and a screen that polls sees what a real server's events would give. Each call that
moves by the clock answers `retryAfterSeconds`, the pace a client should ask again at.

### 10.1 The call desk

A call is a state machine the server moves, never a screen:

```
ringing --answerCall--> open --endCall--> wrapping --(45 s)--> ended
ringing --(40 s, nobody answered)--> missed
```

`CallSession { callId (CALL-2026-0007), state, startedAt, answeredAt?, endedAt?, callerMasked, queue
{ officeId }, agent?, elapsedSeconds, ringSecondsLeft?, wrapSecondsLeft?, outcome?, logged }`. The caller's
number is masked (`+971 50 ••• 0047`: the form is the authority's); no name exists on a call.
`getCallDesk` answers the desk: `provider { status: up | degraded | down }`, `agent { official,
availability: available | busy | away | offline }`, `queue` (ringing calls), `waiting { count,
oldestWaitSeconds }` (the queue as the server counts it, for an agent on a call: how many ring and how long the
oldest has rung, `null` when none does), `session` (the agent's own call or `null`), `recent` (the last five finished), `retryAfterSeconds` (2 while a call rings or is open, 5 when
quiet, 15 when the provider is down). A provider that is down delivers nothing new and refuses
`answerCall` (`provider_down`). `logComplaint`, `logUnlicensedOperator` and `logSafetyCall` take an optional
`callId` and link to it: the call must be the agent's own, `open` or `wrapping`; a safety call still records
only a time and a count. The old `desk.call` (always open) is deprecated: it carries the answered call's
start and elapsed time, or the server's clock and 0 while there is none.
`setAgentAvailability` sets `available`, `away` (a short break) or `offline` (off the desk); while the agent is on
a call the desk says `busy` whatever was set, and the choice is kept for after it. The desk's own poll and the
live status's (`getLiveStatus`) both follow their answer's `retryAfterSeconds` (`useCallDesk`, `useLiveStatus`).

Reasons: `call_not_ringing`, `agent_busy`, `agent_unavailable`, `provider_down` (`answerCall`);
`call_not_open` (`endCall`, a log with a `callId`); `not_found` for a call that has not started or is
another agent's. Audit: the call's own record is the log; the existing logs keep their lines.

### 10.2 API keys

For the import API (`import_reports`) and the map data exchange (`map_exchange`). **The secret is returned
once**, in the answer of `createApiKey` and `rotateApiKey`; the server keeps a SHA-256 and the first
characters (`prefix`, `ak_7f3a`), and no read carries either. A replay on the same idempotency key answers
the first response again (the idempotency window); after that a lost key is revoked and replaced. A key is
`active`, `revoked` or `expired` (its `expiresAt` passed, or a rotation's overlap ended: 30 days). `lastUsedAt`
moves only when a request uses the key (a read never moves it). A vendor's request with a revoked key meets
the import API's `key_revoked`, with an ended one `key_expired` (both in `getPortalApiGuide().errors`). At
most 10 active keys, a key lives a year at most. The map rules' exchange links no longer carry a placeholder
key: `GisExchangeLink.url` has none, `keyId` and `keyState` name the newest active `map_exchange` key (the
key goes in the `Authorization: Bearer` header), and `keyState: none` says to create one. **No secret is
in any committed file** (AGENTS.md rule 8): the fixture makes its sample keys and every secret at run time;
`api.demo.simulateApiKeyRequest` stands in for a vendor's request (demo only).

### 10.3 Directory, sign-in test and provisioning

`getDirectoryConnection` / `saveDirectoryConnection` (`GET` and `PUT /authority/sso`, identity) are the single
sign-on connection: `protocol` (`saml`, `oidc`), a `label` for the button, the SAML provider (`entityId`,
`signInUrl`, the public `certificate` in PEM: a private key is refused; the answer shows it by **fingerprint
ending, end date and days left** only) or the OIDC provider (`issuer`, `clientId` and a write-only
`clientSecret`: asked the first time, kept when left out, never read back: the answer says `clientSecretSet`),
what the service provider's side needs (`serviceProvider`: entity id, ACS address, metadata address), the
`attributeMap` (`email`, `name`, `groups`; an attribute that carries an identity number, phone number or photo
is refused), `jit` (accounts at first sign-in, never an administrator) and the `groupToRole` mapping (a role and
a reach `{ allReach, officeIds, areaIds, sports }` for each provider group, **never administration**: a group
that carries `admin` is refused). Saving is idempotent, takes the `revision`, asks for a step-up
(`security_setting`), is audited and restarts the test. `changeDirectoryDomain` (`POST /authority/sso/domains`)
adds a domain (pending, with the DNS TXT record to create), verifies it or removes it; one domain belongs to one
connection (`domain_taken`). `runSignInTest` (`POST /authority/sso/test`) answers `{ startUrl }` (single use,
withheld from the mutation cache); the browser comes back to the sign-in host with `#test=` and the result is
`lastTest` of the connection: typed `steps` in the order they run, stopping at the first that fails:
`reachable` (ms, or `unreachable` / `timeout`), `certificate` (valid to, days left, or `expired` /
`expires_soon`), `attributes` (a shape per mapped attribute, never a value, and the fields missing) and
`groups` (the groups that give a role, the ones that give none). The demo has no provider: its `startUrl` is on
its own origin and the result is there at once, decided from the address (a sign-in address with `unreachable`
or `timeout` does not answer, one with `expired`, or a certificate that says so, has an expired certificate).
`setProvisioning({ enabled })` (`POST /authority/sso/scim`) switches SCIM 2.0 (`/scim/v2`) on or off: switching
on answers the bearer token **once** (withheld from the mutation cache; the settings keep only its last four
characters) and again rotates it. `getProvisioningStatus` reads the status: the last sync's counts include
`skipped` (what the provider asked and Oversight refused). **A provider's push** goes through the rules
(`src/fixture/directory-rules.ts`, pure and tested): it never changes an administrator (role, reach,
suspension) and never lifts a suspension. `runProvisioningSync` is the demo's stand-in for the provider pushing
(`demoOnly`: a sync takes eight seconds of the clock, `state: running`, `retryAfterSeconds`; the first one in
the demo finds one joiner and one change, later ones nothing new; errors carry a reference (`•••• 4b9e`), never a
name or an address). `getAuthorityPrincipal` (`GET /identity/authority/me`) answers the principal of the session
(no tenant) and `listSecurityEvents` (`GET /authority/security-events`, administrators) the authority's
sign-in and security log: ids, actions and words only (`session.ended_by_policy` carries its reason `idle`,
`absolute` or `method`; the demo does not raise it). The sign-in policy (`saveSignInPolicy`, `PUT
/authority/sign-in`, tenancy) is `{ methods, secondFactor, session, stepUp, invitations, sso }`; its bounds and
the authority's defaults are `SIGN_IN_POLICY_LIMITS` and `AUTHORITY_SIGN_IN_POLICY`.

States of an added connection (`CustomConnection.status`): `asked` until the other system answers
(20 seconds in the fixture; `answerDue`), then `connected`, `failing` or `expired` (the fixture reads it from
the system's name: `expired` or `fail` in it); `testConnection` makes it `testing` for 6 seconds and then
its result (an `expired` connection cannot pass). `not_connected` only reads for one added before states
existed. `listCustomConnections` answers `retryAfterSeconds` while one is `asked` or `testing`.

### 10.4 Boundary import

A job on the server, superseding `inspectBoundaryFile` + `importBoundaries` for an uploaded file (those two
stay, deprecated, with the name-and-size path the board's sample uses). `startBoundaryImport({ fileId })` ->
`getBoundaryImport` (reading for three seconds, then `ready`, `needs_you` or `failed`) ->
`applyBoundaryImport({ importId, nameColumn, projection?, repair, revision })` or `discardBoundaryImport`.
Findings are by shape (position in the file, from 1): `invalid_geometry` (a ring that is not closed or crosses
itself; blocks unless `repair`, which redraws it), `outside_jurisdiction` (blocks, never imported), `overlap`
(warns) and `name_collision` (warns; a name shared by two shapes or with an area of the register).
`importable` says how many shapes come in as is and repaired. The fixture reads a GeoJSON file it holds for
real; a zipped shapefile gets the board's sample findings and needs its projection. Applying writes the
same `BoundarySet` as `importBoundaries` (so the map's planning zones follow) and a line of the audit log.

### 10.5 Registration intake

"Add an academy" is "Start a registration": `startRegistration` creates an `Application` (reference
`APP-2026-0208`) and the register lists the academy as an applicant, as before. Status moves with the clock:
`received` -> `in_review` (twenty seconds) -> `approved` or `declined`; `requestMoreInformation` makes it
`needs_information` and the server's clock brings the reply sixty seconds later (`information_received`, back
to `in_review`). `decideApplication` needs `can.planLicences` and a fresh step-up (`approval`); approving is
refused while information is asked for (`waiting_for_information`). **An approved application becomes a
register entry**: the academy is `licensed` (a licence number, valid a year), listed with the band
`provisional` (no score yet), and counted in the register's head, the overview's academies and licensed
figures, the map's clusters and total, the national view (total and its office) and the session-wide
figures, exactly once. A declined one leaves the register's list and counts nothing. The sheet reads
`getRegistrationOptions` (the areas in reach, the sports, how an academy reports, the length of a name) and sends
`reportsThrough` with the registration (`portal` when absent; `Application.reportsThrough` and the register's row say
it). `addAcademy` is deprecated and still answers the register row: it starts a registration with the contact
role `other` (and `getAddAcademyOptions` is deprecated for `getRegistrationOptions`). When
the approvals engine (section 9) governs applications, the decision becomes a request for a second approver
and the call answers `pending_approval`; the shape of `Application` does not change (not governed yet).
The fixture's counting raises the sample world's tables for the length of each call
(`withApprovedFigures`), so nothing else changed; a map point needs a branch location, which an approved
academy gets from its own first location (not yet asked in this contract: it is a cluster count, not a point).

### 10.6 Portal appeals and typed report errors

`fileAppealAsAcademy({ caseId, grounds, documentFileIds? })` is the academy's own filing through its portal
session (owner or admin; the academy comes from the session, never from the request). It shares the rules of
the official-side `fileAppeal` (kept, for an official recording an appeal): the window, `late` filings that
wait for the chair, `case_closed`, `appeal_exists`, `step_not_appealable`, grounds of 20 to 1000 characters
without a person, up to five `appeal_document` files uploaded in the portal session. A case of another
academy is `not_found`. `listPortalCases` says which steps of the academy's cases may be appealed;
`getPortalAppeal` is the academy's view (grounds, documents, hearing, the late ruling's reason and, once it
stands, the decision with its reasons word for word); the committee, the recorder and each member's
confirmation are the officials' and never sent. `submitPortalReport` refusals are typed field errors
(`ApiFieldError.reason`, `.row`, `.column`): `names_not_accepted` (a field, or a CSV column, with the column
and `row: 1`), `bad_header` (a column of `sport,age_band,girls,boys` missing, or one the form does not know),
`duplicate_rows` (the table's `row`, or the CSV line), `out_of_period` (a `period` that is not the form's, or a
`period` column outside it). The error's own `reason` is the first of them.

### 10.7 Assistant runs

`startAssistantRun({ question, context?, idempotencyKey })` answers `{ runId }`; `getAssistantRun` is polled
(about once a second while `running`); `stopAssistantRun` ends it. `AssistantRun { state: running | answered |
refused | stopped | failed, blocks, lookingAt, answer?, draftRef?, failed?, retryAfterSeconds? }`: the blocks
arrive one at a time (a table whole), `lookingAt` lists the sources of what is written so far (each with its
privacy level), the whole `answer` is the one `askAssistant` gives, and a draft that can go to someone carries
`draftRef.draftId` for `sendAssistantDraft`. A refusal (a child's name, outside reach, a decision) is not
streamed: the run is `refused` at once. Stop keeps what is written. The screening is the start's: words that
hold a person, in the question or the context's route, are `invalid_argument` `person_in_text`; the question
is kept nowhere (the run keeps the answer's catalogue keys). Six starts a minute per official, then
`resource_exhausted` reason `assistant_rate_limit` with `retryAfterSeconds`; where the provider is lost (the demo's "Connection lost") the
run `fails` with `provider_unavailable` after a moment. `askAssistant` stays (deprecated) for compatibility.

### 10.8 Live data

`getLiveStatus` says per surface when its figures are from (`asOf`), when they go stale (`staleAfterSeconds`)
and whether they are `live`, `delayed` or `offline`; the demo's "Connection lost" makes the wall `offline`
and the rest `delayed`. `listChanges({ sinceCursor })` is the feed, polled now (`retryAfterSeconds`) and a
stream later: no cursor starts it now; each change has a `kind`, a time, the domain roots it makes stale
(`refresh`) and, for `count.changed`, the rail's `counter`; nothing a person could read is in it. The fixture
announces from the demo's writes (the runtime notes each write's method): an unlicensed operator or a safety
call is `alert.created`; an alert, a request, a case or an evidence decision moves counters and
`request.updated` / `case.updated`; a named request, a pack publication and the approvals engine's requests are
`approval.requested`. The feed is cut to the caller's sections. A cursor the server no longer holds (or the
demo's reset) answers `reset: true`: the screen reads everything again. The hooks (`useLiveStatus`,
`useChanges`) keep their reads under the query root `live`, so that refreshing what a change makes stale
never refreshes the feed itself; the decisions are pure and tested (`changeFeedStep`, `changeFeedDelayMs`,
`surfaceIsStale`, `worstConnection`). No screen is wired to them yet.

### 10.9 What the screens still lack

Every call of sections 8 to 10 has its screen. Not drawn: the map rules page shows no key state and no "Create a key" action
(the API keys are in Settings); the crest is a path under `/crests`, not a signed file; the reminder and invitation screens show
no delivery state or retry (the sent reports do); the academy's side (`/academy-side/*`) exists in the demo build only, because
in the real product those pages are the academy's own console.

## 11. Open questions to the sign-in session

The route table, the contract and the fixture follow the sign-in-by-realm design of 16 November 2026
(plan `cbc6fc6270:docs/plans/signin-by-realm-2026-11-16.md` and ADRs 0056 and 0057 of the sign-in session, branch
`claude/signin-realms-48f164`; officials never use passwords, a realm session never mints a JWT, the
authority principal has no tenant). The sign-in session answered the three questions this section first
asked, and the answers are folded in:

1. **The official's own sessions** are Better Auth's routes under `/auth`, called with the host session
   cookie (identity): `GET /auth/list-sessions` (`listMySessions`), `POST /auth/revoke-session { token }`
   (`revokeSession`), `POST /auth/revoke-other-sessions` (`signOutEverywhere`: every other session, the current
   one stays) and `POST /auth/sign-out` (`signOut`). Each revoke and sign-out is `session.revoked` in the security
   log. There is **no `extendSession`**: any request touches the realm's idle timer at most once a minute, so
   the call is the demo's only (`demoOnly`, deprecated, the adapter does not map it). The lifetimes of a session
   come from the policy (`lifetimesOf`).
2. **The stable error codes** (the platform's `ERROR_CODE_FIELD`, `"code"`, imported from `@academorix/domain`):
   `step_up_required` (`permission_denied`: a fresh step-up is needed; the reason `reauth_required`),
   `realm_second_factor_required` (`failed_precondition`: the authority requires a second factor and the session
   has none yet; only personal endpoints answer until a step-up; the reason `second_factor_required`),
   `principal_not_allowed` (`not_found`: an authority session on a non-authority endpoint) and
   `authority_principal_required` (`not_found`: a non-official on an Oversight endpoint). The last two are
   non-leaking `not_found`s. They are in `OVERSIGHT_REASON_CODES` (`SIGN_IN_SESSION_REASON_CODES`) and in
   `apps/academorix/docs/src/internal/specs/oversight-error-codes.md`; the demo raises `second_factor_required` (`setDemoAuth({ secondFactor: "missing" })`).
3. **The same-origin `/api` proxy.** The browser reaches every endpoint, Oversight's and the sign-in session's,
   through the same-origin `/api` proxy Worker of the authority's host (ADR 0014 section 4): the session is the
   host-only `__Host-` cookie on that host, which the Worker forwards to `api.academorix.com`. There is no
   cross-origin CORS with credentials (per-authority origins will never be in an allow-list), so the adapter's
   default `baseUrl` `/api` is right. The Worker is built (`apps/oversight/worker/`, 11.1); wiring it into CI and the
   first deploy of an authority host are build lane tasks (rows 21.4 and 21.11); the demo address stays on the fixture.

### 11.1 Built, and checked against the sign-in session's instance (16 November 2026)

The app has an authority-host Worker (`apps/oversight/worker/`), a per-service HTTP adapter and the states
of sign-in. It was run against the sign-in session's own Encore instance (`http://localhost:4170`, its local-only
dev seed and passkey-free dev sign-in at `/dev/seed-authority` and `/dev/sign-in`) through the Worker, with the
`oversight` service answered by the package's mock server in the page (`VITE_OVERSIGHT_MOCK_SERVICES=oversight`:
`services/oversight` does not exist). What ran live and what ran against a stand-in is listed in
`apps/oversight/oversight/README.md` ("Tests"). Differences between what this contract assumed and what that instance
does, each read into the contract by `src/http/identity-wire.ts` (or answered by the Worker) and covered by a
test:

| Assumed here | The instance does | Handled in |
| --- | --- | --- |
| The sign-in host's page is `/realm-host` | `/custom-host?return&state&code_challenge` (the console's `CustomHostPage`, `AUTH_PATHS`); only the API's endpoints are `/identity/realm-host/*`. It hands back to `https://<return>/auth/callback?code&state` (always `https`) | `REALM_HOST_PATH`, `worker/auth.ts` |
| The page keeps the PKCE verifier (`buildSignInRedirect` returns it) | The Worker keeps it in a host-only cookie `__Host-amx_pkce`; the page never holds a verifier. `buildSignInRedirect` is kept (tests, hosts with no Worker) but the app links to `/auth/start` | `worker/auth.ts`, `lib/signin-url.ts` |
| The session cookie is `__Host-oversight` | `__Host-amx_session` (the console's custom-host cookie); the API never sees a cookie, only `Authorization: Bearer`. `OFFICIAL_COOKIE` is the mock server's | `worker/cookies.ts` |
| `getAuthorityPrincipal` answers `{ principal: "authority", authority: { authorityId, ... }, realm }` | `{ principal: { authorityID, role, admin, allReach, officeIDs, areaIDs, sports } }` | `principalFromWire` |
| `getSignInContext`: names are localized text, `copy` is text, `legal` a list | plain strings; `copy.heading`, `copy.welcome` and `defaultLocale` can be `null`; `legal` is `{ privacyUrl, termsUrl }`; the context also answers for organizations (only `authority` is read) | `signInContextFromWire` |
| `acceptInvitation` is public and answers the next `AuthStep` | `POST /authority/invitations/accept { token }` is a *personal* endpoint: it needs the invited person's own session on the sign-in host (verified email = the invited one) and answers `{ authority: { shortName, name } }`. An invitee has no session on an authority host, so the Oversight host cannot call it; the sign-in host's page must | `/invitation/:token`, Worker `/auth/invitation` (see 11.2) |
| `listMySessions` / `revokeSession` / `signOutEverywhere` are Better Auth's routes as they are | `list-sessions` answers raw rows **with each session's `token`** (the sign-in host's own session included) and no `current`; child sessions record the user agent `academorix-custom-host` and no address; `revoke-session` of an unknown token answers 200 `{ status: true }` (no 404); **`revoke-other-sessions` from an authority session also ends the caller** (it deletes the sign-in host's session, whose child this is: 401 afterwards, seen on the instance); `sign-out` answers `{ success: true }` and ends the child only | the Worker answers these three itself (`worker/sessions.ts`): opaque `id`, this authority's sessions only, `current`, the current device named from the request's own user agent, 404 for an unknown id, others ended one by one |
| `completeStepUp` answers `elevated` / `wrong_code` / `locked` | `{ confirmedAt }`; a wrong code is `403 identity_step_up_bad_code` with no attempts left; five a quarter hour, then `429`; a missing `Idempotency-Key` header is `400`; an account with no authenticator app is `400 identity_step_up_no_factor` | `stepUpFromWire`, the adapter's step-up outcomes (attempts counted on the device) |
| `listSecurityEvents` answers `{ items: [{ id, actor: { id, role } ... }] }` and takes `limit` | `{ events: [{ action, actorId, at, details, realmKind, subjectId }] }`, no id, no role, `before` as the cursor, `403 identity_authority_admin_only` for anyone else | `securityEventsFromWire` (`actor.role` is optional now) |
| A 401 says `session_expired`, `session_idle` or `session_revoked` | `identity_session_ended` (the realm's policy ended it: the idle or absolute limit, or a method no longer accepted: the wire does not say which), once, on the first call after the end; every later call finds no session (`identity_invalid_or_missing_credentials`). A signed-out, revoked or past-its-day session is that second one | `reasonOfCode`, `noteSessionEnded` (the reason of the first 401 is kept until the next sign-in) |

Other things confirmed: a `Secure`, `__Host-` cookie is accepted by Chromium over `http://<name>.localhost`;
an authority session on an academy endpoint is `404 principal_not_allowed` (the Worker answers `404
not_available` first for any path an authority host does not use); `GET /identity/authority/me` is refused
with `realm_second_factor_required` while the realm's second factor is due, as any non-personal endpoint is,
so the session read is where the step-up sheet opens; the API's context call strips a port from `host`.

### 11.2 Assumed, missing or open

- **The sign-in host's invitation page** (built, ACA-2998 F22; `apps/academorix/console/src/routes/authority-invite.tsx`).
  The emailed link is `<auth host>/authority-invite#token=` and the Worker's `/auth/invitation` form post
  answers one 303 to `<auth host>/authority-invitation?return=<host>#token=`; the token is always in the
  fragment, taken out of the address at boot and sent in a request body. The page looks the invitation up
  (`POST /public/authority/invitations/lookup`), sends a signed-out person through the normal sign-in and back, and
  on Accept calls `POST /authority/invitations/accept`; it then sends the browser to `https://<return>/auth/start`
  only when the server knows `<return>` as an authority's host. Still open: adding a passkey on that page (the
  invited person adds one in Sign-in & security, and the authority host's own second-factor step asks for it),
  and an invited person with no Academorix account signs up through the normal sign-in first. The three non-open
  states (`expired`, `used`, `unknown`) need nothing from it.
- **Step-up for a passkey-only official.** `POST /identity/me/step-up` takes a TOTP or backup code and needs an
  enrolled authenticator app (`identity_step_up_no_factor` otherwise). An official who signs in with a passkey
  and never enrolled one cannot satisfy `step_up_required` or `realm_second_factor_required` from this page: the
  sheet says so. A passkey step-up endpoint (`/identity/me/step-up/passkey`) is still the request to the build
  lane.
- **The user agent of an authority session.** The exchange is made by the Worker, so the session records
  `academorix-custom-host` and no address. The Devices page names only the current device (from the request);
  the others read "Unknown device". The exchange could take the browser's `User-Agent` as a body field.
- **`revoke-other-sessions`** should leave the caller's session alone, or end only the realm's others; the
  Worker works around it.
- **The unknown reasons** of an ended session (idle, absolute, method) are one word on the wire.
- **`services/oversight`.** Nothing of the authority's own data has run against a real server: `getSession`
  (the composite, with `auth` lifetimes, `can` and the profile), every `/oversight/*` route and the files
  routes. In the hybrid mode the page's mock answers them as the sample official, which is not the
  principal the identity service names (the Devices page shows the identity service's role and reach).
- **A passkey step-up**, `GET /authority/sso/scim`, `requestNewInvitation` (no endpoint: provider-side),
  `extraRoles` and an invitation's reach are unchanged from the earlier list: not built on the session's side.
- **A real single sign-on connection** was not run (the instance has none): the button, its `required` rule and
  the `sso` method are drawn from the context in the MOCK journeys only.
- The host's Worker was run under Node (the same handler functions) and checked with `wrangler deploy --dry-run`;
  it has not run under `wrangler dev` or on Cloudflare.

## 12. The inspection spine (wave 1: contract and fixture)

Source: `OVERSIGHT-INSPECTION-IMPACT.md`, `PRESENCE-AND-PROOF.md` and `INSPECTION-END-TO-END.md` (16 Nov 2026), both accepted by
the owner. Contract files `src/contracts/visit-kinds.ts`, `checklist-packs.ts`, `presence.ts`, `visit-mode.ts`, `handshake.ts` and
`mystery.ts`; pure rules `@academorix/oversight-api/checklist` (`src/checklist/`, shared with `services/oversight` like the privacy
module); fixture `src/fixture/checklist-packs.ts` (the platform forms engine's checklist kind, simulated with the proposed shapes),
`packs.ts`, `presence.ts`, `visit-mode.ts`, `handshake.ts`, `mystery.ts`, state in `spine-data.ts`. Every call is additive: nothing
that existed was removed, and the older calls keep working (the list is `apps/academorix/docs/src/internal/oversight/inspection-wave-1.md`).

### 12.1 The ten owner questions: answers assumed, owner to confirm

The ten questions of section 8 of the impact document are still open. Each is built on the design lane's recommended answer, as one
constant (`INSPECTION_ASSUMPTIONS`, `contracts/visit-kinds.ts`) or one fixture rule, so flipping it changes no shape.

| # | Question | Assumed, owner to confirm | Where it is one switch |
| --- | --- | --- | --- |
| 1 | Does the web `/inspector` follow the presence lock? | Yes, with assurance `web_passkey`, behind a flag: `VisitRules.presenceLock` is `off` until turned on | `webInspectorFollowsLock`, `presenceLockDefault`, `saveVisitRules` |
| 2 | Offline start (and an offline evidence or close stamp) | Single-use challenges pre-issued with the pack, a batch per purpose (`VisitPack.challenges`: five for a start, five for evidence, two for the close; each signs only its own purpose's stamp) | `offlineStart`, `preIssuedChallenges` |
| 3 | Severity | From the pack; the inspector can only raise it (`severity_below_pack`) | `severity`, `severityRaises` |
| 4 | An immediate measure from an incident | The duty officer takes it for four hours; a second person (never the same: `same_approver`) confirms within 24 hours | `immediateMeasure` |
| 5 | Who decides "appears permanently closed" | A licensing officer: the new capability `can.decideClosures`, never automatic | `closureDecidedBy` |
| 6 | The licence code on site | May change on the academy's own screen: a rotating display (30 seconds) | `licenceCode`, `licenceCodeOf` |
| 7 | Kinds of visit | Nine: routine, first licence, renewal, follow-up, complaint, measure in force, closure day, thematic, mystery; announced or not is the kind's rule | `VISIT_KINDS`, `VISIT_KIND_RULES` |
| 8 | Review and rotation | One clean visit in ten is also reviewed; the same inspector at most twice in a row at one academy (a warning until `inARowEnforced`) | `reviewSamplePct`, `maxVisitsPerInspectorInARow`, `inARowEnforced` |
| 9 | Hand-the-phone signing | The weakest, flagged form: assurance `hand_phone` | `handPhone` |
| 10 | Time accounting | Kept 12 months in detail; the inspector is told in words (`VisitTime.timeAccounting`) | `timeAccountingMonths` |

Three capabilities are new in the session: `can.reviewVisits` (the supervisor right: review queue, a visit's timeline, the exceptions
inbox, bound devices and rebinds; the head of licensing), `can.planMysteryVisits` (restricted, not implied by `planInspections`; the head
of licensing) and `can.decideClosures` (the licensing officer's closure decision; the head of licensing).

### 12.2 Checklist packs, the pack a visit pins, and answers

<!-- gen:routes:start inspections-packs -->
| Method | Route | Level | Who | Write | Wire | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| `listChecklistPacks({ kind? })` | `GET /oversight/checklist-packs` | B | a signed-in official | no | 200; session official; query `kind` | the checklist packs and their versions: kind, visit kind, title, version, `status` (`published` or `superseded`), counts, the module slots with the condition of each, and the standards pack version they test. Not the standards pack (`listStandardPacks`) |
| `getChecklistPack({ packId, version? })` | `GET /oversight/checklist-packs/:packId` | B | a signed-in official | no | 200; session official; query `version` | one version of a pack (the one in force when `version` is absent) with its items: wording as data per language, answer type, options and range, evidence rule, severity and reply time, gate, pillar and weight, the condition. `not_found` for an unknown pack or version |
| `listChecklistModules({ source? })` | `GET /oversight/checklist-modules` | B | a signed-in official | no | 200; session official; query `source` | the modules packs are assembled from, every published version, each with its items and the key it is held under in the platform's forms engine (`formKey`). `source` is `core`, `sport`, `facility` or `kind` |
| `getChecklistDiff({ packId, from, to })` | `GET /oversight/checklist-packs/:packId/diff` | B | a signed-in official | no | 200; session official; query `from`, `to` | what changes between two versions of a pack: items added, removed and changed (by field) and the modules whose version moved. `pastVisitsRescored` is always false: a visit keeps the version it started with |
| `getVisitPackProposal({ academyId, branchId, kind, date?, addModules?, removeModules? })` | `GET /oversight/pack-proposals` | B | `can.planInspections` | no | 200; session official; query `academyId`, `branchId`, `kind`, `date`, `addModules`, `removeModules` | the pack the system proposes for an academy's branch and a kind of visit, from the academy's own facts (sports, facilities, licence): the modules with why each is there and whether a supervisor may remove it, the items, counts, re-checks of a follow-up and the estimated minutes, and the version of the kind's pack it rests on (`packVersion`: the one in force on `date`, today when absent, with a newer one the day is before; the visit keeps the version for ever). `addModules` and `removeModules` preview a change. `invalid_argument` for `mystery` (`planMysteryVisit`) or a module that is unknown or cannot be removed |
| `getVisitPack({ inspectionId })` | `GET /oversight/inspections/:inspectionId/pack` | B | `can.conductInspections`, the visit's own inspector or `can.reviewVisits` | no | 200; session official | the visit's frozen pack as the phone downloads it: the pinned `packRef`, the items (re-checks of a follow-up marked), the facts on file, the place (outline, margin, kind), a batch of single-use challenges for a start with no signal (owner question 2, assumed) and an `etag` |
| `drawSample({ inspectionId, itemKey })` | `POST /oversight/inspections/:inspectionId/samples` | B | `can.conductInspections`, the visit's own inspector | yes | 200; session official; body `itemKey`; `X-Oversight-Request`, `Idempotency-Key` | the server picks the sample of a sample item (masked references of adults' files); asking again answers the same draw. `invalid_argument` at `itemKey` for an item that takes no sample |
<!-- gen:routes:end -->

<!-- gen:routes:start inspections-answers -->
| Method | Route | Level | Who | Write | Wire | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| `submitItemAnswer({ inspectionId, itemKey, packVersionId, value, note?, evidenceFileIds?, seq, capturedAt })` | `PUT /oversight/inspections/:inspectionId/answers/:itemKey` | B | `can.conductInspections`, the visit's own inspector | yes | 200; session official; body `packVersionId`, `value`, `note`, `evidenceFileIds`, `seq`, `capturedAt`; `X-Oversight-Request`, `Idempotency-Key` | answers an item by its type; the outcome is derived from the item's rules and every change is kept. `AnswerResult`: `accepted`, `duplicate` (same `seq`) or `rejected` (`older_than_stored`), the outcome, `evidenceMissing`, the finding it proposes (severity and reply time from the pack) and, for a scan, what the register says. `failed_precondition` `not_started`, `visit_closed`, `visit_paused`, `pack_version_mismatch`, `evidence_required`; `invalid_argument` at `value`; `unsupported_type` for a video or a voice file until the files service takes them (A13) |
| `attachEvidence({ inspectionId, itemKey?, fileId, sha256, capturedAt, stamp?, fromGallery? })` | `POST /oversight/inspections/:inspectionId/evidence` | B | `can.conductInspections`, the visit's own inspector | yes | 201; session official; body `itemKey`, `fileId`, `sha256`, `capturedAt`, `stamp`, `fromGallery`; `X-Oversight-Request`, `Idempotency-Key` | puts an uploaded file (purpose `visit_photo`, clean) on the visit as evidence with its fingerprint, the time it was taken, the stamp taken with it and whether it came from the gallery. At most the item's number of files; `already_recorded` for a file already on the visit |
| `getVisitClosePreview({ inspectionId })` | `GET /oversight/inspections/:inspectionId/close-preview` | B | `can.conductInspections`, the visit's own inspector or `can.reviewVisits` | no | 200; session official | what blocks the close: items unanswered, a not met without evidence, a not seen or not applicable without a reason (the last two only for a visit answered by type), the outcome counts, the findings, whether the integrity line is asked and the close handshake's state |
| `amendVisit({ inspectionId, itemKey, newValue, reason })` | `POST /oversight/inspections/:inspectionId/amendments` | B | `can.conductInspections`, the visit's own inspector or `can.reviewVisits` | yes, step-up `approval` | 201; session official; body `itemKey`, `newValue`, `reason`; `X-Oversight-Request`, `Idempotency-Key` | after the close nothing is edited: a correction is an amendment with a reason (10 to 500 characters, no person) and its author, the old and new outcome kept. `failed_precondition` `not_closed`. Audited (`visit_amended`) |
<!-- gen:routes:end -->

- A **checklist pack** is assembled from **modules** (`core`, `sport:*`, `facility:*`, `kind:*`), each versioned. A visit pins the
  assembled snapshot (`ChecklistPackRef`: pack id, `packVersionId`, content hash, the modules with their versions and a supervisor's
  changes, the platform form versions) at plan time and keeps it for ever; a later version never re-scores it (`getChecklistDiff`
  says `pastVisitsRescored: false`). The pack of a visit of the sample world is pinned at first need, at the version in force on its date.
- The system **proposes** the pack from the academy's own facts (its sports, a pool or a gym, its licence); a supervisor adds or removes
  modules **with a reason** (10 to 500 characters, no person): `planInspection` takes `modules` and answers `pack`, `proposedPack` and
  `changedModules`. A module that is unknown is `invalid_argument` with reason `module_unknown`; one that cannot be taken out (core, a
  kind's own) `module_not_removable`; one that is not in the pack `module_not_in_pack`; one already in it `module_already_in`; one that
  cannot be added (a mystery scenario, a follow-up's) `module_not_addable`. A reason shorter than 10 or longer than 500 characters, or one that names a person, is `invalid_argument` with reason `reason_invalid` (field `reason`). Audited (`visit_pack_changed`).
- **Answers are typed** (`ItemAnswer`, 17 types) and always have a derived **outcome**. The rules are the pure module's
  (`checkItemAnswer`): a number outside its range, a choice flagged as not met, a past date that counts as not met, a stopwatch over its
  limit, a sample with a not met in it, a disputed record, an expired or revoked scan, each give "not met" by themselves. A count is of
  adults or equipment, a sample of adults' files or equipment checks: **nothing about a child is an answer**, and every free text refuses
  a person (`person_in_text`). Video and voice answers are in the contract and refused in the fixture with `unsupported_type` until the
  files service has the purposes (A13).
- `submitItemAnswer` keeps every change of an answer (old and new value, time, `seq`); a repeat of a `seq` answers `duplicate`, an older
  one `rejected` (`older_than_stored`); a not met answers the finding it proposes (severity and reply time from the pack). It refuses with
  `not_started`, `visit_closed`, `visit_paused`, `pack_version_mismatch` and `evidence_required` (a picture item with no picture).
- A visit answered through `submitItemAnswer` **closes against its whole pinned pack**: `getVisitClosePreview` and `closeVisit` refuse
  `items_unanswered`, `evidence_missing` (a not met without its evidence) and `reason_missing` (a not seen or not applicable with no
  reason). A visit answered through the older `answerChecklistItem` closes against the older checklist, where only an unanswered item
  blocks it. After the close nothing is edited: `amendVisit` (reason, author, `not_closed` before the close, step-up `approval`).
- `recordFinding` takes `itemId` or, for a finding outside the checklist, `standardKey` (or `other`, which the supervisor places:
  `needsPlacing`), a pin on the venue plan, `fixedWhileThere` and `academyTold`; with `packVersionId` its severity defaults to the pack's.

### 12.3 Proof of presence and the sixteen ways through

<!-- gen:routes:start inspections-presence -->
| Method | Route | Level | Who | Write | Wire | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| `stampVisit({ inspectionId, kind, challengeId, assertion, place?, placeDeclined?, method, entrancePhotoFileId?, supervisorCode?, deviceTime, seq, signals?, silent? })` | `POST /oversight/inspections/:inspectionId/stamps` | B | `can.conductInspections`, the visit's own inspector | yes | 201; session official; body `kind`, `challengeId`, `assertion`, `place`, `placeDeclined`, `method`, `entrancePhotoFileId`, `supervisorCode`, `deviceTime`, `seq`, `signals`, `silent`; `X-Oversight-Request`, `Idempotency-Key` | the proof of an event: the bound device's signature of a one-time challenge and where and when. The server decides `at_place`, `by_code`, `off_site` or `declined` from the position and the outline plus the margin, flags what looks wrong (never blocking) and says whether the start may go on. No biometric data. A repeat of a `seq` answers the first stamp. `failed_precondition` `challenge_used`, `challenge_expired`, `code_not_confirmed`, `device_not_bound`; `permission_denied` `assertion_invalid`, `code_invalid`. `silent` is for a restricted visit only |
| `checkPlace({ inspectionId, place })` | `POST /oversight/inspections/:inspectionId/place-check` | B | `can.conductInspections`, the visit's own inspector | no, no `Idempotency-Key` | 200; session official; body `place`; `X-Oversight-Request` | how far the inspector is from the place, whether the start is unlocked and where "Navigate" goes. Read-only: nothing is recorded (a POST because the position stays out of the URL) |
| `confirmPlaceByCode({ inspectionId, code })` | `POST /oversight/inspections/:inspectionId/place-code` | B | `can.conductInspections`, the visit's own inspector | yes | 200; session official; body `code`; `X-Oversight-Request`, `Idempotency-Key` | weak signal or indoors: the code on the academy's own rotating display, valid for its window and the one before. Five wrong tries lock it (`failed_precondition` `code_attempts`); a wrong one is `permission_denied` `code_invalid` |
| `proposeVisitPlace({ inspectionId, place, signFileId })` | `POST /oversight/inspections/:inspectionId/place-proposals` | B | `can.conductInspections`, the visit's own inspector | yes | 201; session official; body `place`, `signFileId`; `X-Oversight-Request`, `Idempotency-Key` | "It is not here": proposes the right place from where the inspector stands with a photo of the new sign; opens the finding "address differs from the licence" and a place decision for the office |
| `decideVisitPlace({ proposalId, decision, reason? })` | `POST /oversight/place-proposals/:proposalId/decision` | B | `can.reviewVisits` | yes | 200; session official; body `decision`, `reason`; `X-Oversight-Request`, `Idempotency-Key` | the office accepts or rejects a proposed place. `failed_precondition` `already_decided`. Audited (`place_decided`) |
| `recordAttemptedVisit({ inspectionId, gateFileId, reason })` | `POST /oversight/inspections/:inspectionId/attempts` | B | `can.conductInspections`, the visit's own inspector | yes | 201; session official; body `gateFileId`, `reason`; `X-Oversight-Request`, `Idempotency-Key` | nobody there or closed: an attempt is counted for the academy; a revisit is suggested, and after `attemptsBeforeNotice` a notice goes out |
| `reportVisitException({ inspectionId, kind, evidenceFileId?, refusedByRole?, nameAsGiven?, note? })` | `POST /oversight/inspections/:inspectionId/exceptions` | B | `can.conductInspections`, the visit's own inspector | yes | 201; session official; body `kind`, `evidenceFileId`, `refusedByRole`, `nameAsGiven`, `note`; `X-Oversight-Request`, `Idempotency-Key` | `appears_permanently_closed` (with a photo) or `entry_refused` (by role, an adult's name as given is optional, a refusal opens a finding). Never automatic: a licensing officer decides a closure. Free text refuses a person |
| `listVisitExceptions({ kind?, state?, inspectorId?, cursor?, limit? })` | `GET /oversight/visit-exceptions` | B | `can.reviewVisits` | no | 200; session official; query `kind`, `state`, `inspectorId`, `cursor`, `limit` | the exceptions and decisions waiting for the office, open first then newest, paged by cursor: place proposals, attempted visits, closures, refused entries, start approvals, visits an inspector cannot make, conflicts, requests for help and immediate measures. Each says whether the caller may decide it |
| `getVisitExceptionCounts({ from?, to? })` | `GET /oversight/visit-exceptions/counts` | B | `can.reviewVisits`, or the `reports` section | no | 200; session official; query `from`, `to` | the exceptions counted by kind over a period and the caller's reach (every kind, a kind with none as zero, and how many are still waiting) and the start stamps off site: what the reports say of the ways through the lock and what the inbox's kinds show |
| `decideVisitException({ exceptionId, decision, reason? })` | `POST /oversight/visit-exceptions/:exceptionId/decision` | B | `can.reviewVisits`; a closure needs `can.decideClosures` | yes | 200; session official; body `decision`, `reason`; `X-Oversight-Request`, `Idempotency-Key` | decides an exception: `confirm` or `dismiss` a closure, `acknowledge` the others, `confirm` an immediate measure (the first confirmation starts it for a fixed time, a second person confirms it, never the same one: `same_approver`) or `lift` it. A place proposal or a start approval has its own call (`invalid_argument` `wrong_kind`) |
| `cannotMakeVisit({ inspectionId, reason, safetyAcknowledged })` | `POST /oversight/inspections/:inspectionId/cannot-attend` | B | `can.conductInspections`, the visit's own inspector | yes | 201; session official; body `reason`, `safetyAcknowledged`; `X-Oversight-Request`, `Idempotency-Key` | "I can't make this visit": the safety prompt must be answered first (`safety_unconfirmed`); the visit goes back to the pool, the stop is reassigned and the day's route is worked out again |
| `declareConflict({ inspectionId, kind })` | `POST /oversight/inspections/:inspectionId/conflicts` | B | `can.conductInspections`, the visit's own inspector | yes | 201; session official; body `kind`; `X-Oversight-Request`, `Idempotency-Key` | a conflict of interest found on site: the visit is reassigned and the declaration kept; the planner reads it (`InspectionPlanOptions.inspectors[].conflict`) and refuses the pair (`conflict_of_interest`) |
| `requestSupervisorApproval({ inspectionId, reason })` | `POST /oversight/inspections/:inspectionId/start-approvals` | B | `can.conductInspections`, the visit's own inspector | yes | 201; session official; body `reason`; `X-Oversight-Request`, `Idempotency-Key` | anything the table of ways through does not cover: asks the supervisor to approve the start. `already_asked` while one waits |
| `approveVisitStart({ exceptionId, reason })` | `POST /oversight/visit-exceptions/:exceptionId/start-approval` | B | `can.reviewVisits` | yes, step-up `approval` | 200; session official; body `reason`; `X-Oversight-Request`, `Idempotency-Key` | the supervisor approves from the office with a reason: a one-time code for fifteen minutes the inspector enters in a stamp. Nobody approves their own start. A secret: withheld. Audited (`visit_start_approved`), counted in the reports |
| `rescheduleVisit({ inspectionId, date, time, reason })` | `POST /oversight/inspections/:inspectionId/reschedule` | B | the visit's inspector, `can.reviewVisits` or `can.planInspections` | yes | 200; session official; body `date`, `time`, `reason`; `X-Oversight-Request`, `Idempotency-Key` | an interrupted visit moves to the same day or another; answers the calendar row. `failed_precondition` `visit_closed` for a visit that is over |
<!-- gen:routes:end -->

<!-- gen:routes:start session-devices -->
| Method | Route | Level | Who | Write | Wire | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| `issuePresenceChallenge({ purpose, inspectionId })` | `POST /identity/presence/challenges` | B | `can.conductInspections`, the visit's own inspector | yes | 201; session official; body `purpose`, `inspectionId`; `X-Oversight-Request`, `Idempotency-Key`; service identity | a one-time challenge for a stamp (`start`, `evidence`, `close`) or a handshake, for five minutes. A secret: withheld from the mutation cache. Owned by identity (ask A12) |
| `listBoundDevices({ scope? })` | `GET /identity/devices` | B | a signed-in official; `scope=authority` needs `can.reviewVisits` | no | 200; session official; query `scope`; service identity | the caller's bound devices (a name and a key id: no biometric data) and the rebinds waiting; `scope=authority` reads, for a manager, the devices of the officials whose reach meets theirs (an official outside it is not listed) |
| `beginDeviceBinding({ name, kind, platform })` | `POST /identity/devices/bindings` | B | a signed-in official | yes, step-up `security_setting` | 201; session official; body `name`, `kind`, `platform`; `X-Oversight-Request`, `Idempotency-Key`; service identity | starts binding this phone or browser to the caller's account; answers the options its key is made with. A secret: withheld |
| `completeDeviceBinding({ bindingId, publicKeyId, attestation? })` | `POST /identity/devices/bindings/:bindingId/completion` | B | a signed-in official | yes, step-up `security_setting` | 201; session official; body `publicKeyId`, `attestation`; `X-Oversight-Request`, `Idempotency-Key`; service identity | stores the new key's id with what the operating system said about the app and the device. Audited (`device_bound`) |
| `requestRebind({ deviceId, reason })` | `POST /identity/devices/:deviceId/rebind` | B | a signed-in official, for the caller's own device | yes | 201; session official; body `reason`; `X-Oversight-Request`, `Idempotency-Key`; service identity | a new phone or changed biometrics: asks a manager to approve binding again; the device is `rebind_pending`. `already_requested` while one waits |
| `approveRebind({ rebindId, decision })` | `POST /identity/devices/rebinds/:rebindId/approval` | B | `can.reviewVisits` | yes, step-up `approval` | 200; session official; body `decision`; `X-Oversight-Request`, `Idempotency-Key`; service identity | a manager approves (the old key stops working) or declines (it works as before); never one's own request (`same_approver`); a rebind of an official outside the manager's reach is `not_found`. Audited (`rebind_decided`) |
<!-- gen:routes:end -->

- A visit starts on site: the bound phone signs a one-time challenge after Face ID (`issuePresenceChallenge`, then `stampVisit`); the
  server decides `at_place`, `by_code`, `off_site` or `declined` from the position and the branch outline plus the margin (150 m by
  default), flags what looks wrong and never blocks on a flag. **No biometric data is ever sent or stored**: a bound device is a name and
  a key id. The challenge works once and for five minutes (`challenge_used`, `challenge_expired`); a proof that does not match is
  `permission_denied` `assertion_invalid`; a device that is not bound `device_not_bound`. The demo's passkey is simulated
  (`demoAssertionOf`). Location is read at each event (start, each piece of evidence, the end), never as a trail.
- The supervisor's code (`approveVisitStart`) is a **start** code only: it is bound to the inspection, random, kept hashed, valid for fifteen minutes, locked after five wrong tries (`code_attempts`) and consumed by the first start stamp it passes. One approval therefore never covers an evidence or close stamp.
- With the lock **on**, `startVisit` refuses without a stamp that says `startAllowed` (`failed_precondition` `place_not_confirmed`); with
  it off a start off site is allowed and flagged.
- The sixteen cases (`PRESENCE_CASES`, `PRESENCE_CASE_CALLS`): not there yet (`checkPlace`), weak signal (`confirmPlaceByCode` then a
  `licence_code` stamp: `code_not_confirmed`, `code_attempts`, `code_invalid`), not at this address (`proposeVisitPlace`,
  `decideVisitPlace`), nobody there (`recordAttemptedVisit`), appears permanently closed and entry refused (`reportVisitException`;
  a closure is decided by `decideVisitException` with `can.decideClosures`), not safe (`requestHelp`), cannot make it (`cannotMakeVisit`,
  after the safety prompt: `safety_unconfirmed`), reassigned (`reassignedAt`), conflict of interest (`declareConflict`, then
  `conflict_of_interest` at planning), interrupted (`pauseVisit`, `resumeVisit`, `rescheduleVisit`), refuses to sign (`closeVisit`
  `receipt: refused`), no signal or battery (the pack and its challenges travel with the phone; a rebind locks a lost phone), no fixed
  place (`place.kind` `fixed`, `session` or `appointment`), tampering (flags in the stamp), anything else (`requestSupervisorApproval`
  then `approveVisitStart`: a one-time code and a reason). `decideVisitException` on a place proposal or a start approval is
  `invalid_argument` `wrong_kind`. Every way through is counted (`VisitException.counted`).
- Binding (`beginDeviceBinding`, `completeDeviceBinding`, step-up `security_setting`), `requestRebind` and `approveRebind` (step-up
  `approval`; never one's own request) are identity's routes (`/identity/...`).
- **Wave 4 (web).** The devices an authority-wide read shows are the devices of the officials whose reach meets the caller's
  (`listBoundDevices({ scope: "authority" })`); a rebind of an official outside it is `not_found` for `approveRebind`, as an id that does
  not exist. `VisitException.detail` carries `proposalId` for a place proposal (the exception has no decision call: `decideVisitPlace`
  takes the proposal) and `reason` for a start approval (why the inspector asks). `getVisitExceptionCounts({ from?, to? })` counts the
  exceptions by kind, zeros included, over the caller's reach, with the start stamps off site; it feeds the reports' "visit exceptions"
  view and the inbox's kinds. `VISIT_RULES_LIMITS` gives the range of every number of the rules for visits (`saveVisitRules` refuses one
  outside it at its field). Pre-issued challenges (`VisitPack.challenges`) are for a `start` stamp only: an evidence or close stamp with
  no signal needs a challenge per purpose (open item in `apps/academorix/docs/src/internal/oversight/inspection-wave-4.md`).

### 12.4 Visit mode, time, incidents, rules and reviews

<!-- gen:routes:start inspections-visit-mode -->
| Method | Route | Level | Who | Write | Wire | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| `recordVisitEvents({ inspectionId, deviceId?, events })` | `POST /oversight/inspections/:inspectionId/events` | B | `can.conductInspections`, the visit's own inspector | yes | 200; session official; body `deviceId`, `events`; `X-Oversight-Request`, `Idempotency-Key` | events of visit mode in a batch (1 to 200), deduplicated by `(device, seq)`: duplicates are counted, not refused. A reference is a key, never words. `failed_precondition` `not_started` |
| `pauseVisit({ inspectionId, reason, at? })` | `POST /oversight/inspections/:inspectionId/pause` | B | `can.conductInspections`, the visit's own inspector | yes | 200; session official; body `reason`, `at`; `X-Oversight-Request`, `Idempotency-Key` | pauses the visit with a reason (`incident`, `break`, `office_call`, `other`); the on-site clock stops. `at` is the device's time of the press for a pause that waited on the phone. `already_paused` |
| `resumeVisit({ inspectionId, at? })` | `POST /oversight/inspections/:inspectionId/resume` | B | `can.conductInspections`, the visit's own inspector | yes | 200; session official; body `at`; `X-Oversight-Request`, `Idempotency-Key` | resumes a paused visit. `at` is the device's time of the press, as for `pauseVisit`. `failed_precondition` `not_paused` |
| `requestHelp({ inspectionId, place? })` | `POST /oversight/inspections/:inspectionId/help` | B | `can.conductInspections`, the visit's own inspector | yes | 201; session official; body `place`; `X-Oversight-Request`, `Idempotency-Key` | "I need help": the supervisor is told and sees the place at that moment, and the visit stops with the reason. The shared position is kept only on the open request (`detail.place`, the deciding supervisor's view) and is removed when the supervisor acknowledges it; the record keeps who, when and the state (assumed, DPO to confirm) |
| `getVisitTimeline({ inspectionId })` | `GET /oversight/inspections/:inspectionId/timeline` | B | `can.reviewVisits` | no | 200; session official | the visit's events, stamps, pauses and time out of the app, the handshake's state, the amendments and the incidents (no names), the analysis (answers, fast answers, median seconds, out-of-app and on-site seconds) and the review flags. Never the academy; kept `timeAccountingMonths` months |
| `getVisitTime({ inspectionId })` | `GET /oversight/inspections/:inspectionId/time` | B | `can.conductInspections`, the visit's own inspector | no | 200; session official | the inspector reads only the time on site, where the visit stands (the mode, and why it is paused) and what is kept and for how long, in words (`timeAccounting`) |
| `getPackTimings()` | `GET /oversight/pack-timings` | B | `inspections` section | no | 200; session official | the usual minutes visits of each pack take, which makes the day's routes realistic, and the default for a pack with no timing yet |
| `listVisitTimes({ from?, to?, inspectorId?, outlier?, cursor?, limit? })` | `GET /oversight/visit-times` | B | `can.reviewVisits` | no | 200; session official; query `from`, `to`, `inspectorId`, `outlier`, `cursor`, `limit` | the time on site of closed and running visits against the usual time of their pack over the caller's reach, outliers flagged (under 40% or over 200% of the pack's usual time), paged by cursor. Time taken by the app, never typed; never a person's movements; kept `timeAccountingMonths` months |
| `getInspectorTimes({ from?, to? })` | `GET /oversight/visit-times/inspectors` | B | `can.reviewVisits` | no | 200; session official; query `from`, `to` | the same by inspector over a period (visits, time on site against the packs, outliers short and long) for the officials in the caller's reach: planning and review, never a stopwatch |
| `reportIncident({ inspectionId, kind, actionTaken?, involved?, ageBand?, groupKey?, at, where?, note?, statutoryReportMade? })` | `POST /oversight/inspections/:inspectionId/incidents` | B | `can.conductInspections`, the visit's own inspector | yes | 201; session official; body `kind`, `actionTaken`, `involved`, `ageBand`, `groupKey`, `at`, `where`, `note`, `statutoryReportMade`; `X-Oversight-Request`, `Idempotency-Key` | something that happens during the visit, structured: kind, what was done, who by role, an age band, a group key, when and where. An immediate danger alerts the duty officer (an exceptions row waiting for a measure); a worry about a child's safety asks only whether the report the law asks for was made: it stores that, by whom and when, and takes no text and no detail (`text_not_accepted`). No name, no picture |
<!-- gen:routes:end -->

<!-- gen:routes:start settings-visits -->
| Method | Route | Level | Who | Write | Wire | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| `getVisitRules()` | `GET /oversight/settings/visit-rules` | B | a signed-in official | no | 200; session official | the authority's rules for visits: the presence lock (a flag, off until the owner turns it on), the margin in metres (default 150), attempts before a notice, the review sample (default 10), the mystery reveal days, the most visits one inspector makes in a row at one academy (default 2), report days, the mystery checklist minutes and the months time is kept. `revision` and `canEdit` |
| `saveVisitRules({ presenceLock?, placeMarginMeters?, attemptsBeforeNotice?, reviewSamplePct?, mysteryRevealDays?, maxVisitsPerInspectorInARow?, reportDays?, licenceCodeValidMinutes?, mysteryExtensionMaxMinutes?, foreignUnsentMaxDays?, immediateMeasureHours?, immediateMeasureSecondPersonHours?, supervisorCodeMinutes?, codeAttempts?, pressWindowHours?, presenceChallengeMinutes?, deviceBindingMinutes?, revision? })` | `PUT /oversight/settings/visit-rules` | B | `can.manageSettings` | yes | 200; session official; body `revision`, `presenceLock`, `placeMarginMeters`, `attemptsBeforeNotice`, `reviewSamplePct`, `mysteryRevealDays`, `maxVisitsPerInspectorInARow`, `reportDays`, `licenceCodeValidMinutes`, `mysteryExtensionMaxMinutes`, `foreignUnsentMaxDays`, `immediateMeasureHours`, `immediateMeasureSecondPersonHours`, `supervisorCodeMinutes`, `codeAttempts`, `pressWindowHours`, `presenceChallengeMinutes`, `deviceBindingMinutes`; `X-Oversight-Request`, `Idempotency-Key`, `If-Match` | changes them; a field left out is kept. A change that weakens the control on a visit (the presence lock turned off, a wider place margin, more attempts before a notice, a smaller review sample, more visits in a row) needs a fresh step-up (`security_setting`, `reauth_required` without one); a change that keeps or tightens it does not. `aborted` `stale_revision` for an older view. Audited (`visit_rules_saved`) |
<!-- gen:routes:end -->

<!-- gen:routes:start inspections-reviews -->
| Method | Route | Level | Who | Write | Wire | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| `listVisitReviews({ state?, flag?, cursor?, limit? })` | `GET /oversight/visit-reviews` | B | `can.reviewVisits` | no | 200; session official; query `state`, `flag`, `cursor`, `limit` | closed visits for the office to look at, flagged ones first and a share of clean ones (`reviewSamplePct`), paged by cursor. The flags never reach the academy |
| `decideVisitReview({ reviewId, decision, reason? })` | `POST /oversight/visit-reviews/:reviewId/decision` | B | `can.reviewVisits` | yes | 200; session official; body `decision`, `reason`; `X-Oversight-Request`, `Idempotency-Key` | accepts a visit, asks for a follow-up or escalates it; a reason (10 to 500 characters) unless accepted. `already_decided`. Audited (`visit_review_decided`) |
<!-- gen:routes:end -->

- **Visit mode is the app's**: the server keeps the events the app sends (a batch of 1 to 200, deduplicated by `(device, seq)`), a pause
  with its reason (`already_paused`, `not_paused`) and a request for help (the supervisor sees the place at that moment). **Time is taken by
  the app, never typed.** The inspector reads only the time on site and what is kept in words (`getVisitTime`); the timeline, the analysis
  (fast answers, out-of-app seconds) and the flags are for `can.reviewVisits` and never reach the academy (`getVisitTimeline`).
- **An incident is structured** (`reportIncident`): kind, what was done, who by role, an age band, a group key, when and where. The group key is one of the academy's published keys (`u10`, `mixed`, `adult`), never free text, so no field can carry a child's name. A note is up
  to 300 characters and refuses a person; a worry about a child's safety takes **no text** (`text_not_accepted`) and **no detail field either** (`actionTaken`, `involved`, `ageBand`, `groupKey` and `where` are refused with `detail_not_accepted`; an empty list counts as none) and stores only the fact
  and time of the statutory report. An immediate danger alerts the duty officer through an exceptions row waiting for a measure.
- `VisitRules` hold the authority's numbers (section 12.1); a stale revision is `stale_revision`.
- The review queue holds flagged closed visits first (`off_site_start`, `fast_answers`, `evidence_missing`, `tamper_signal`,
  `long_out_of_app`) and a share of clean ones (`random_sample`, decided by the visit's id so it does not change).

### 12.5 The handshake and the receipt

<!-- gen:routes:start inspections-handshake -->
| Method | Route | Level | Who | Write | Wire | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| `beginHandshake({ inspectionId, phase })` | `POST /oversight/inspections/:inspectionId/handshakes` | B | `can.conductInspections`, the visit's own inspector | yes | 201; session official; body `phase`; `X-Oversight-Request`, `Idempotency-Key` | the seed of the inspector's changing code for `start` or `close`, the seconds it lasts and the token of the public page. A new seed ends the one before. A secret: withheld. Never for a mystery visit. `failed_precondition` `not_started`, `visit_closed` |
| `skipHandshake({ inspectionId, phase, reason })` | `POST /oversight/inspections/:inspectionId/handshake-skips` | B | `can.conductInspections`, the visit's own inspector | yes | 201; session official; body `phase`, `reason`; `X-Oversight-Request`, `Idempotency-Key` | skips the handshake with a reason; the record says "not confirmed by the academy". `already_confirmed` |
<!-- gen:routes:end -->

<!-- gen:routes:start academySide-handshake -->
| Method | Route | Level | Who | Write | Wire | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| `lookupHandshake({ code })` | `POST /academy/handshakes/lookup` | B | an academy official | yes | 200; session portal; body `code`; `X-Oversight-Request`, `Idempotency-Key` | the academy reads the inspector's code: the inspector's name and approved photo, the authority and the kind of visit. One `not_found` for an unknown, expired, used or another academy's code; rate limited (`too_many_attempts`). Never a position, a flag or a mystery visit |
| `confirmHandshake({ representative, code })` | `POST /academy/handshakes/confirmation` | B | an academy official | yes | 200; session portal; body `code`, `representative`; `X-Oversight-Request`, `Idempotency-Key` | the academy confirms: both sides hold a tick and the same time; who stood for the academy (role and name as given) is kept. A confirmation is evidence, never a key |
| `refuseHandshake({ reason, code })` | `POST /academy/handshakes/refusal` | B | an academy official | yes | 200; session portal; body `code`, `reason`; `X-Oversight-Request`, `Idempotency-Key` | the academy refuses, with a reason from a list: recorded as obstruction like a refused entry; the visit goes on |
| `requestPublicHandshakeCode({ token })` | `POST /oversight/public-handshake/code` | A | public | yes | 200; session none; body `token`; `X-Oversight-Request`, `Idempotency-Key` | the public page of an academy off Academorix asks for a one-time code, sent to the contact on its licence. The same answer for every token: nothing is revealed before the code |
| `completePublicHandshake({ token, code, representative })` | `POST /oversight/public-handshake/completion` | B | public, with the one-time code | yes | 200; session none; body `token`, `code`, `representative`; `X-Oversight-Request`, `Idempotency-Key` | confirms with the code; answers only the inspector's name and photo, the authority and the kind of visit. One `permission_denied` `code_invalid` for every failure, `too_many_attempts` after five |
| `getVisitReceipt({ visitId })` | `GET /academy/visits/:visitId/receipt` | B | an academy official | no | 200; session portal | the academy's summary of a visit on its own screen: the inspector, both handshake times, the findings by severity with their reply dates and the receipt's state. `not_found` for a visit that is not its own or has not begun |
| `signReceived({ visitId, decision, representative })` | `POST /academy/visits/:visitId/receipt` | B | an academy official | yes | 200; session portal; body `decision`, `representative`; `X-Oversight-Request`, `Idempotency-Key` | the academy signs "Received" (saw the findings, not that it agrees) or declines, with who stood for it; recorded with its assurance. `already_answered` |
<!-- gen:routes:end -->

- The inspector's phone holds a seed (`beginHandshake`: a secret, withheld from the cache) and shows a six-digit code that changes
  every 30 seconds; the server derives the same code from the seed (`handshakeCodeOf`: demonstration grade, the platform's piece is an
  HMAC, ask A12). The academy reads it (`lookupHandshake`: the inspector's name and **approved photo**, the authority, the kind), and
  confirms with who stands for the academy (`confirmHandshake`). An unknown, expired, used or another academy's code is one `not_found`;
  tries are counted per academy session (not globally): ten wrong codes shut the lookup for ten minutes (`resource_exhausted` `too_many_attempts`, `Retry-After`), and the lock is checked BEFORE the code, so a correct code does not pass while it holds; a correct code resets the count. The seed is 128 random bits from a secure source made by the server for one handshake and kept encrypted (it must be readable to derive the code), never in a log; it expires with the handshake. **A confirmation is never a key**: a refusal (`refuseHandshake`)
  is recorded as obstruction and the visit goes on; a skip (`skipHandshake`) says "not confirmed by the academy". Never for a mystery visit.
- An academy off Academorix confirms on the public page: `requestPublicHandshakeCode` answers the same for every token (nothing is revealed
  before the code); `completePublicHandshake` answers only the inspector's name and photo, the authority and the kind, and one
  `code_invalid` for every failure, `too_many_attempts` after five. A new code asked AFTER the wait (`retryAfterSeconds`, 30 s) starts the five tries again; asked inside the wait nothing changes, so asking in a loop gains nothing. A real server also makes the new code a different one (the demo's code is derived from the handshake's id and does not change) and counts tries per token. Nothing is sent in the demo.
- The academy signs **"Received"** (`signReceived`, never "agreed"; `already_answered`); on the inspector's phone it is `closeVisit`
  with `handPhone: true`, assurance `hand_phone`, flagged.

### 12.6 Mystery visits

<!-- gen:routes:start inspections-mystery -->
| Method | Route | Level | Who | Write | Wire | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| `listMysteryScenarios()` | `GET /oversight/mystery/scenarios` | B | `can.planMysteryVisits` | no | 200; session official | the scenarios a mystery visit can play, with the brief and the usual minutes. Restricted: anyone else is `permission_denied` and told no more |
| `listMysteryVisits()` | `GET /oversight/mystery/visits` | B | `can.planMysteryVisits`, or the inspector it is assigned to (their own only) | no | 200; session official | mystery visits and their state (`planned`, `on_site`, `checklist_due`, `window_closed`, `submitted`, `revealed`). In no other list of visits |
| `planMysteryVisit({ academyId, branchId, scenarioKey, window, inspectorId })` | `POST /oversight/mystery/visits` | B | `can.planMysteryVisits` | yes, step-up `approval` | 201; session official; body `academyId`, `branchId`, `scenarioKey`, `window`, `inspectorId`; `X-Oversight-Request`, `Idempotency-Key` | assigns a scenario to an inspector the academy has not met in its last three visits (`inspector_known`), not on leave. A window of at most 14 days. The audit line names neither the academy nor the visit (`restricted_record_changed`) |
| `submitMysteryChecklist({ visitId, answers })` | `POST /oversight/mystery/visits/:visitId/checklist` | B | the inspector it is assigned to | yes | 200; session official; body `answers`; `X-Oversight-Request`, `Idempotency-Key` | the short checklist after leaving: every item once. `failed_precondition` `not_started`, `not_ready`, `window_closed` (after the checklist minutes unless extended), `already_answered`. A not met is a finding only once revealed |
| `extendMysteryChecklist({ visitId, minutes, reason })` | `POST /oversight/mystery/visits/:visitId/extension` | B | `can.planMysteryVisits` | yes | 200; session official; body `minutes`, `reason`; `X-Oversight-Request`, `Idempotency-Key` | gives more time to answer (5 to 120 minutes, at most 120 in all) with a reason (10 to 500 characters, never a person), audited. `failed_precondition` `not_waiting` |
| `revealMystery({ visitId })` | `POST /oversight/mystery/visits/:visitId/reveal` | B | `can.planMysteryVisits` | yes | 200; session official; `X-Oversight-Request`, `Idempotency-Key` | tells the academy (`getMysteryReveal`). `failed_precondition` `not_submitted` before the checklist, `already_done`. Audited without naming the academy |
<!-- gen:routes:end -->

<!-- gen:routes:start academySide-mystery -->
| Method | Route | Level | Who | Write | Wire | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| `getMysteryReveal()` | `GET /academy/mystery-reveals` | B | an academy official | no | 200; session portal | the mystery visits revealed to the academy and only those: the scenario, what was found and what happens next (by default an announced follow-up, not a penalty) |
<!-- gen:routes:end -->

- Restricted: a mystery visit is in no list of visits, calendar, route or academy page, and never on the academy's side before the reveal.
  Only an official with `can.planMysteryVisits` and the inspector it is assigned to read it; anyone else is `permission_denied` (a list) or
  `not_found` (a visit). `planMysteryVisit` takes a step-up (`approval`); the inspector must not be one the academy has met in its last three
  visits (`inspector_known`). The phone stamps silently (`stampVisit` with `silent`); the short checklist is answered within 30 minutes of
  leaving (`window_closed` after, `not_started`, `not_ready`, `not_waiting`, `not_submitted`), unless a supervisor extends it. A scenario's
  items are yes or no and outcomes only: no picture, no sound, nothing of a child. Findings are not corrective actions until the reveal; the
  default is an announced follow-up, not a penalty. The audit line names neither the academy nor the visit (`restricted_record_changed`).

### 12.7 Privacy rules of the spine (unchanged)

Officials never see a child's name; a named record appears only inside an approved request view with step-up; safeguarding is counts and
times only; a suppressed cell says "Fewer than 6". Every free text of the spine (a reason, a note, a representative's name, an integrity
declaration, a name as given at a refused entry) goes through the person-in-text refusal, and the structures that matter (an incident, a
sample, a count) hold no field that could carry a child. The spine adds rows to the PII tables of the package's `AGENTS.md`.

### 12.8 Planning (wave 2: additive reads the plan sheet and the route screen need)

Nothing was removed. The additions, each optional so an older client keeps working:

- `getVisitPackProposal` takes `date` (the day of the visit; today when absent) and answers `packVersion`: the pack, its version, the day
  it was published, the day the version was chosen for (`inForceOn`) and a newer version the day is before (`newer`). The version in
  force on the day of the visit is the one proposed and pinned; the visit keeps it for ever, and a later version never changes it.
  `planInspection` pins the version in force on its `date` the same way (it used to take the newest).
- `ChecklistPackRef.version` is the base pack's version a snapshot was assembled from, so a screen can say "pack version 3" on a visit.
  `InspectionRow.packVersion` and `InspectionEntity.packVersion` (with `InspectionEntity.visitKind`) carry it to the calendar, the
  list and the drawer.
- `InspectionPlanOptions.rotation` is the authority's rule for one inspector at one academy in a row (`maxInARow`, `enforced`): the
  planner is warned before the press (`inARow` of each inspector is already there) and `planInspection` answers `warnings`
  (`same_inspector_in_a_row`) or refuses (`too_many_in_a_row`) as `enforced` says.
- `PlanInspectionInput.notice` (`announced` or `unannounced`) settles whether the academy is told, for a kind whose rule in
  `VISIT_KIND_RULES` is `either` (a measure in force); any other kind refuses it with `invalid_argument` at `notice`.
- `RouteStop.lock` says where a stop stands for its inspector: `not_today`, `locked` (the presence lock is on and the place is not
  confirmed), `ready`, `started`, `paused`, `closed` or `reassigned`, with `presenceLock` and, after the close, how many amendments
  were made and when the last was. It is the server's reading; a screen only says it.
- A supervisor's change to a visit's pack needs no second person in this contract (`planInspection` is not a governed call): the
  change is kept with who made it and the reason (`visit_pack_changed`). If the owner asks for four eyes on module changes, that is a
  governed method and a state of the plan, not a screen.
- `listInspections` takes `visitKind` (one of the nine kinds) beside the older `kind`, and each row carries `visitKind` and
  `packVersion`: the calendar's kind filter is the nine, and a mystery is never in a list.
