# Oversight backend brief (for the build lane)

Status: written on 17 Nov 2026 at the end of the web finishing run, branch `feat/oversight-beta-demo`. This is the one
document a team needs to start `services/oversight`. It does not repeat the spec; it says what to build, in which order,
what already exists to build against, and what is still open. Nothing here was run against a real server: no
`services/oversight` exists.

Read with: `apps/academorix/docs/src/internal/specs/oversight-api.md` (the contract, sections 1 to 11), `apps/academorix/docs/src/internal/specs/oversight-error-codes.md`,
ADRs 0060 to 0066 (Oversight's, all Proposed), ADRs 0056 and 0057 (the sign-in session's, Accepted, branch
`claude/signin-realms-48f164`), `apps/academorix/docs/src/internal/policies/dpia-oversight.md`, `packages/oversight/api/AGENTS.md`,
`apps/oversight/oversight/README.md` ("The authority host", "Production mode").

## 1. Purpose

The Oversight web app is finished on the front end. Every screen reads and writes through the hooks of
`@academorix/oversight-api/react`; nothing calls `fetch`; only `apps/oversight/oversight/src/functions/backend.function.ts` imports an adapter.
When the real API exists, **only the adapter is swapped** (`VITE_OVERSIGHT_DATA=http`, or the per-domain switch
`VITE_OVERSIGHT_DATA_<DOMAIN>`): no screen, hook or contract type changes. The backend's job is therefore to answer the
contract exactly. The proof is the parity suite (section 5), run against `services/oversight`.

The contract today: **354 calls in 27 domains, 186 of them writes** (294 and 146 before the inspection spine's 59 calls, `apps/academorix/docs/src/internal/specs/oversight-api.md` section 12) (`OVERSIGHT_ROUTES`; the contents table in spec
section "Contents" is generated). By owner of the route (`RouteSpec.service`): 307 are Oversight's own
(`services/oversight`), 44 are identity's (the authority principal, members, invitations, single sign-on, sessions,
passkeys, step-up, the sign-in conversation, presence challenges and bound devices) and 2 are tenancy's (`getSignInContext`, `saveSignInPolicy`). 15 calls are
`providerSide` (the sign-in conversation: the identity provider's, never mapped by the adapter), 2 are `demoOnly`
(`extendSession`, `runProvisioningSync`) and 6 are `deprecated` (kept because contract tests still drive them).

## 2. Decisions already taken

These are decisions, not questions.

1. **The academy side stays demo-only in the web app.** The screens under `/academy-side/*` (an academy's own pages:
   requirements, findings reply, sharing a record for a request, visits, the log of openings) exist only in the demo
   build. In the real product those pages live in the academy's own console. The contract keeps the ACADEMY SIDE (25
   calls) and ACADEMY RECORD (6 calls) domains because the backend must serve them to whoever calls on the academy's
   behalf (section 9, question 4).
2. **The portal has its own sign-in door on the portal session.** `/portal/*` opens only for a signed-in academy and says
   why a session ended. The server half is owed by the build lane: the Worker's portal-host hand-off, the identity side
   of `beginPortalSignIn` / `completePortalSignIn` and their mapping in the HTTP adapter (both are `providerSide` today,
   so the adapter rejects them with `NotAvailableError("provider-side")`).
3. **No visit-pack call exists.** The inspector's pack is `getVisitChecklist` per visit (the app keeps it on the device).
4. **WebAuthn sign-off is a documented seam.** `closeVisit` carries no sign-off assurance, so the inspector's sign-off is a
   button; the presence proof (Face ID or passkey assertion) is a mobile-app matter. When the call exists the assertion
   travels in the `close` item's payload (`apps/oversight/oversight/src/functions/outbox-send.function.ts`, `writeFor`).
5. **Writes are never queued offline in the app shell.** A write fails at once with "No connection. Nothing was saved."
   and the person presses again with the form's own intent key. The inspector app is the one exception and has its own
   outbox (the device is the client's: the server never knows what waits on a phone; every item is replay-safe by its own
   idempotency key).
6. **A write refused for step-up is not replayed automatically.** The sheet opens, the person confirms, the person presses
   again; the same intent key is sent.
7. **`createDownload` is the document link call, `createPreview` is the brand image preview.** A preview of a brand image
   is not recorded as a download; it answers brand images only and is withheld from client caches like every signed link.
8. **Fine appeal window: 14 days.** `appealWindowDays` is `{ warning: 14, fine: 14, measure: 30 }` in the sample profile
   (owner decision of 15 Nov 2026). It is the authority's profile; no screen holds the number.
9. **Privacy rules are absolute** and are the server's: officials never see a child's name; a named record appears only
   inside an approved request view (second approver, step-up, watermark, three logs); safeguarding appears only as counts
   and times; every count under the floor (never below 6) is "Fewer than 6" with secondary suppression and the exports
   carry the same cut; free text that holds a person is refused.
10. **Officials never use passwords.** Single sign-on where the authority connected one (then required), otherwise a
    passkey, with a second factor, and a step-up before a named record or an approval.

## 3. How to build it (phases)

The owner's decision on the go for `services/oversight` is **still pending** (REMAINING-TASKS row 21.7); this is the plan
to follow once it is given. Placement is also pending: ADR 0066 recommends an eighth service group `services/oversight/`.

**Phase 0, foundations (other lanes first).** The authority principal in identity (ADR 0057: `AuthData.principal`, built on
the sign-in session's branch), the second RLS dimension `app.authority_id` in `@academorix/db` (`authorityTableSql`,
`withAuthority`), the registered error codes, the audit chain generalised from tenant to owner id (ADR 0065), a
skeleton generator from the route table.

**Phase 1, the fixture on the server (first proof of the wire).** One new directory `services/oversight`, no edit of an
existing service. One Encore `api({ ... })` per route as a top-level literal, request and response types from the
contract, skeletons generated from `OVERSIGHT_ROUTES` (ADR 0062). The service answers all 307 of its routes by running
the fixture world kept in Postgres, in a beta environment only, starting from the mock server that already puts the
fixture behind the wire protocol (`createMockServer().handleRequest`). The app flips to `VITE_OVERSIGHT_DATA=http`, the
parity suite runs against the real server and any drift is fixed. This world is sample data and must never reach a
production cell with a real authority (`check-no-fixtures --dist` keeps it out of the web build).

**Phase 2, read-only core, module by module.** Replace the fixture with real implementations, reads first (the register,
academies, the figures store, map, overview, national view, alerts, standards, evidence, inspections, cases, audit,
safeguarding counts, reports), each ending in its isolation test.

**Phase 3, writes, then the rest.** The governed writes and the approvals engine, requests (level D), cases, evidence
decisions, standards, alert rules; files, exports and imports as jobs; portal and registration intake; the Assistant.

### Modules, order and effort

The owner's estimate for the contract as built is **about 24 to 33 engineer-months**, phased with the read-only core
first. The split below is the Oversight lane's allocation of that range to modules (engineer-months, minimum to maximum),
for the build lane to re-estimate. The 12 rows sum to 24.0 to 33.0. The inspection spine (section 8) and the mobile app
are **not** in it.

| # | Module (contract domains) | Calls | Phase | Effort |
| --- | --- | --- | --- | --- |
| 0 | Foundations: authority principal consumer, RLS dimension, error catalogue, idempotency and rate limit by authority, audit generalisation, skeleton generator, CORS/proxy facts | n/a | 0 | 2.5 to 3.0 |
| 1 | Fixture on the server over Postgres (all 307 routes, beta only) | 307 | 1 | 1.5 to 2.0 |
| 2 | Figures store and the feed from academies (versioned events, suppression at source and again at read, hexagon aggregation job, rollups) | feeds OVERVIEW, MAP, PARTICIPATION, ENTITIES | 2 | 3.0 to 4.0 |
| 3 | Register, academies, entities, map, overview, national view, participation (SESSION's `getSession`, OVERVIEW 3, MAP 9, ENTITIES 2, ACADEMIES 18, REGISTER 3, PARTICIPATION 2) | 37 + session | 2 | 3.0 to 4.0 |
| 4 | Standards, evidence, inspections and corrective actions, alert rules and the nightly alerts engine (STANDARDS 13, EVIDENCE 6, INSPECTIONS 18, ALERTS 7) | 44 | 2 to 3 | 3.0 to 4.0 |
| 5 | Cases, appeals and the ladder, safeguarding counts and the referral hand-off, the call desk with a telephony adapter (CASES 13, SAFEGUARDING 5, CALLS 9) | 27 | 2 to 3 | 3.0 to 3.5 |
| 6 | Requests (level D), the approvals engine, openings and the mirror lines in the academy's audit and the family's access log (REQUESTS 9, ACCESS 18, AUDIT 7) | 34 | 3 | 2.0 to 3.0 |
| 7 | Files, exports, imports and reports as jobs (FILES 6, EXPORTS 5, REPORTS 13: schedules, runs, deliveries; boundary import and provisioning jobs in SETTINGS) | 24+ | 3 | 3.0 to 3.5 |
| 8 | Settings: brand, plan, connections, boundaries, API keys; the directory, SCIM and members are identity's (SETTINGS 36, mostly identity and tenancy routes) | 36 | 3 | 1.0 to 1.5 |
| 9 | Portal and registration intake (PORTAL 12, ONBOARDING 15 and the applications in ACADEMIES, ACADEMY SIDE 25 and ACADEMY RECORD 6 for the academy's console) | 58 | 3 | 1.0 to 1.5 |
| 10 | The Assistant through `platform/ai` (ASSISTANT 6: runs, stop, drafts), flag, evals, DPIA row | 6 | 3 | 1.0 to 1.5 |
| 11 | Hardening: isolation tests per module, parity run, performance, observability, residency checks, DPIA closure | n/a | all | 1.0 to 1.5 |

## 4. What the contract package gives the backend

| Asset | Where | Use |
| --- | --- | --- |
| The contract | `packages/oversight/api/src/contracts/*` (`OversightApi`) | request and response types; `Count`, `Rate`, `BandedCount`, `Page<T>` |
| The route table | `src/http/routes.ts` (`OVERSIGHT_ROUTES`, 354 `RouteSpec`s) | verb, path, where each field travels, level, who, step-up, idempotent, `success`, `async`, `governed`, `service`, `providerSide`. The source of truth (ADR 0062) |
| Generated OpenAPI 3.1 | `apps/academorix/docs/src/internal/specs/oversight-api.openapi.json` | review artefact; `x-oversight` carries level, who, step-up, idempotent, async, governed |
| Generated JSON Schemas | `src/http/schemas.generated.json` | one schema per input and output |
| Generated spec tables | `apps/academorix/docs/src/internal/specs/oversight-api.md` section 4 (between the `gen:routes` markers) and the contents table | `pnpm --filter @academorix/oversight-api gen:spec`; `gen:spec:check` and `contract.spec-drift.test.ts` fail on drift |
| The privacy module | `@academorix/oversight-api/privacy` (`src/privacy/`) | pure and dependency free: suppression (`privacyFor`, floor 6, rate base), reach (`resolveReach`, `inReach`, wire reach `reachGrantOf`), the person-in-text refusal (`holdsAPerson`, `refuseAPerson`) and the export guard (`assertExportable`). Import it; never copy a rule (ADR 0010, 0061) |
| The approvals module | `@academorix/oversight-api/approvals` (`src/approvals/`) | the pure state machine: steps, different approvers, 7 day expiry, the decision's transition, applied exactly once (ADR 0065). The service keeps the store and applies the four governed actions (`issueCaseStep`, `approveRequest`, `saveStandardChange`, `requestPackPublication`) |
| Error code proposals | `apps/academorix/docs/src/internal/specs/oversight-error-codes.md` | 206 proposed `oversight_<reason>` codes from reasons, three family defaults, plus the sign-in session's own three; `core.reason-codes.test.ts` keeps the file and `OVERSIGHT_REASON_CODES` equal. Not registered: the build lane's call (section 9, question 1) |
| The wire protocol | spec section 7, ADR 0063 | the platform's error shape, `Idempotency-Key`, `If-Match` revisions, cursor paging, `Retry-After`, `ETag` on polling, cancellation |
| The mock server | `src/http/mock-server.ts` (`createMockServer`, `createMockFetch`) | **the reference behaviour**: the fixture behind the HTTP form of every call (CSRF header, cookie, idempotent replay with `Idempotency-Replayed`, `If-Match`, `202`, `Retry-After`). `inject(method, error)` makes any failure |
| The fixture | `@academorix/oversight-api/fixture` | the sample world and the rules of every call as running code: what each call answers, refuses and writes |
| The contract tests | `src/contract.test.ts` and about 80 `contract.*.test.ts` files (102 test files in the package) | **the acceptance suite**: written against `OversightApi`; `ADAPTERS` lists the adapters under test (the fixture today); add the HTTP adapter pointed at an environment seeded with the same sample world |
| The parity harness | `src/http.parity.test.ts`, `http-parity-kit.ts`, `http-parity-inputs.ts` | every call through the HTTP adapter and the mock server against the same call on an identical fixture world; run it with the adapter pointed at `services/oversight` (`PARITY_REPORT=1` prints the table). The calls not driven are the `demoOnly` ones and the sign-in conversation |
| Wire helpers | `errorToWire`, `apiErrorFromWire`, `STATUS_OF_FAMILY` (`src/core/errors.ts`) | the one mapping between an error and status, headers and body |
| Identity wire readers | `src/http/identity-wire.ts` | how the contract reads identity's and tenancy's own answer shapes (principal, sign-in context, security events, step-up) |

How to check it all: `pnpm --filter @academorix/oversight-api typecheck | lint | test | gen:spec:check`.

## 5. Principal and realm facts

From ADR 0056 (realm registry, Accepted) and ADR 0057 (the authority principal, Accepted), both on the sign-in session's
branch `claude/signin-realms-48f164`, and from ADRs 0060 to 0066 (ours, Proposed).

- An authority is a **realm**, not a tenant. An official has no tenant, grants or scope; the authority, the official and
  the reach come from the host and the session, never from a request. `X-Tenant-Hint` and `X-Scope-Path` are ignored.
- `AuthData` carries `principal: "member" | "authority"`. An authority session resolves to `principal: "authority"` with
  `{ authorityID, role, admin, allReach, officeIDs, areaIDs, sports }` and no tenant. Membership and the authority's status
  are re-read every request.
- Isolation both ways is central: `lib/principal-guard.ts` is mounted first by every service and refuses an authority
  principal on every authenticated endpoint not tagged `authority` or `personal` (a non-leaking `not_found`);
  `authorityCaller()` refuses everyone else. `services/oversight` uses `authorityCaller()` and tags its endpoints
  `authority`.
- **Members, invitations, single sign-on, SCIM, sessions, passkeys and the security log are identity's** and never copied
  into Oversight's store (`/authority/members`, `/authority/invitations`, `/identity/authority/me`,
  `GET /authority/security-events`). Oversight's own audit view stays for Oversight data actions.
- The host decides the realm. `GET /public/sign-in/context?host=` (tenancy) answers presentation-safe fields only; an
  unknown host is always `unknown_host`. Authority hosts (`oversight.`, `register.`, `portal.`) are verified realm hosts
  (TXT and CNAME, Cloudflare for SaaS) of the Worker.
- Sign-in is the identity provider's, on `auth.academorix.com`: PKCE hand-off through `/custom-host` and
  `/identity/realm-host/exchange`; the authority host holds a host-only `__Host-amx_session` cookie, set by the Worker and
  never visible to page script. A realm session never mints a JWT. Policy per realm (methods, second factor, idle 30 min,
  absolute 12 h, step-up window 10 min) is applied by the auth handler.
- Step-up is `POST /identity/me/step-up { code }` (a second-factor code), reason `reauth_required` mapped to the platform's
  `step_up_required` (`permission_denied`, 403, the 10 minute window of `services/platform/service-kit/step-up.ts`). The sign-in session's
  codes: `realm_second_factor_required`, `principal_not_allowed`, `authority_principal_required`.
- **CORS and proxy.** The browser calls only its own origin: `/api/*` on the authority's host is the same-origin proxy of the
  authority-host Worker (`apps/oversight/oversight/src/worker/proxy.ts`). It forwards to `API_ORIGIN` with one `Authorization: Bearer`
  and no cookie, origin, referer or client address, never returns `Set-Cookie`, allows only the paths of
  `OVERSIGHT_ROUTES` (`/oversight|academy|portal|register|authority/*` and a handful of identity paths) and refuses a
  write whose `Origin` is not the host's own or that lacks `X-Oversight-Request: 1` (the CSRF rule lives in the Worker).
  A per-authority origin is never in a CORS allow-list, so `services/encore.app` `global_cors` needs **no Oversight
  origin**; the headers the proxy passes both ways (`X-Request-Id`, `Idempotency-Key`, `If-Match`, `If-None-Match`,
  `Retry-After`, `RateLimit-*`, `ETag`, `Idempotency-Replayed`) must not be stripped by anything in between.
- **Session and device facts the Worker works around**, to fix at the source: Better Auth's `list-sessions` returns every
  session's bearer token (the Worker answers the three device routes itself); `revoke-other-sessions` from an authority
  session also ends the caller; `revoke-session` of an unknown token answers 200; realm sessions record the user agent
  `academorix-custom-host` and no address; the 401 reason is one word `identity_session_ended`.

## 6. The service checklist (`services/oversight`)

From `OVERSIGHT-CONFORMANCE.md` section 5, with where the front-end work changed the row. "Open" means the backend does it.

| # | Requirement | State after this run |
| --- | --- | --- |
| 1 | Placement in a service group; `encore.service.ts` with the read-only and impersonation middlewares; one file per primitive | Open. Placement undecided (ADR 0066: an eighth group, recommended) |
| 2 | Own `SQLDatabase` with `migrations/` | Open |
| 3 | RLS `ENABLE` and `FORCE` on every owned table. **An authority has no tenant**: the template is tenant-only (`tenantTableSql` reads `app.tenant_id`, `withTenant` sets only that), so `@academorix/db` needs `app.authority_id`, `authorityTableSql` and `withAuthority`. Never put an authority id in `tenantID` | Open, blocked on the platform piece |
| 4 | Isolation test: authority B cannot read A; an official limited to one office or area; an authority principal sees no tenant table and a tenant member no authority table; level D only to asker and approver | Open |
| 5 | Every 4xx from `coded.*` with a code in `ERROR_CODES`; the service joins `error-codes-coverage.test.ts` | Proposals written and tested (206 codes); registration open |
| 6 | Idempotency on every write, keyed by authority (`idem/:authority/:op/:key`), `request_in_progress` 409 and `Idempotency-Replayed`; never store signed links in a stored result | Open; the mock server is the reference behaviour |
| 7 | Rate limits on public endpoints (register search, portal, sign-in context, sign-in steps) with salted hashes; `RateLimit-*` headers | Open |
| 8 | `readOnly` and `humanOnly` guards on level D, safeguarding counts, audit read and exports (refuse system-job and support-session AuthData) | Open |
| 9 | Step-up on the sensitive writes of `OVERSIGHT_STEP_UP` (10 minute window) | Open; names settled (`step_up_required`) |
| 10 | Endpoints declared once: `services/endpoints.json` entries `oversight.*`, `api:registry:check`, inventory | Open. The script that diffs `oversight.*` entries against `OVERSIGHT_ROUTES` is not written (ADR 0062) |
| 11 | CORS only in `services/encore.app` | Closed in effect: same-origin proxy, no Oversight origin needed (section 5); keep the exposed headers intact |
| 12 | Audit through `audit.recorded`: the platform chain is per tenant; authority actions have no tenant; the academy must still see openings of its records | Open and hard (ADR 0065: the authority's own chain, generalise `@academorix/audit`, mirror lines in the academy's audit and the family's access log by a system context bound to one academy) |
| 13 | Versioned events from each academy's figures job; `account-erased` | Open (section 7) |
| 14 | Erasure: an official erased with the account; authority offboarding; an academy leaves an authority | Open |
| 15 | `AGENTS.md` with a PII table, README, `isolation.test.ts`, `encore test` green | Open; the PII rows exist for the fixture (`AGENTS.md` root row "Oversight") and must be rewritten for real data |
| 16 | Secrets only `secret("Name")`, value set by a human through Infisical | Open (SSO metadata, telephony, delivery providers, tile service) |
| 17 | Files through `platform/files` slots (private bucket, scan, 5 minute signed URLs); exports and imports as jobs (`packages/figentra/workflows`); new file purposes to register with the files owner (brand logo, evidence, appeal, facility photo, boundary file, portal CSV, export) | Open; the upload and export protocols are specified (spec section 8) and the web app is built to them |
| 18 | Data residency: deployed in the authority's cell, every store in that region | Open (ADR 0066) |
| 19 | Reuse of pure code: privacy, reach, text refusal, approvals state machine, spec generator | **Done on the package side**: `./privacy` and `./approvals` are exported and tested; import them |

## 7. Data-feed questions (figures from the academy and care services)

The authority's store is fed by each academy's figures job in the same regional cell (spec rule 8: no live query into an
academy). The backend and the owning services must agree:

1. Which service emits what, as **versioned events** (`apps/academorix/docs/src/internal/standards/event-versioning.md`, `event-versions.mjs`): active
   athletes per academy counted once across sports (enrolment); athletes by sport, age band, gender and area; staff counts
   and credential statuses (a status, dates and four characters of a reference, never a background check result);
   attendance and retention rates; incident counts by kind; referral and concern counts; sessions for the near-live
   counters (every 5 minutes).
2. **Triage events** ("triaged on time": severity and on time, ids only) and the safeguarding count events at triage and at
   referral need the DPO's sign-off before they go live; until then only "concerns raised" (a count of `concern_raised`
   alerts) exists. Small safety counts are banded (`none`, `under`, `atLeast`) below office level: the DPO to confirm.
3. Incidents by kind and signed off in time are a new aggregate use of incident data: a legal basis is needed (study 02,
   section 7; DPIA question 2).
4. Suppression at source in the academy's context **and again at read** in the authority's store (secondary suppression and
   rate suppression need the whole table and the official's reach). `tenancy.academy_rollups` (ADR 0030) already holds
   some of these figures: reuse or a second store is open (section 9, question 6).
5. Population estimates (the statistics office's layer), the hexagon aggregation job (a fixed grid per jurisdiction,
   athletes counted at the branch, suppression per month) and a routing engine on self-hosted road data in the authority's
   region (coverage) are new jobs.
6. **Per-figure partial reads.** The overview and the wall are read as one call; one failing figure fails the call. The
   front end shows the part that failed alone only where the contract has a separate call. A per-figure read is a contract
   gap (section 10).

## 8. Platform asks for the inspection design (INSPECTION and the forms engine)

From `OVERSIGHT-INSPECTION-IMPACT.md` section 2 (32 conflicts, about 40 new calls, waves 1 to 8). The web app does not build
the inspection spine (below). When it is built, the shapes of the fixture should equal the platform's so the swap is the
adapter's. The asks of the forms engine (`services/platform/forms`) and the platform:

| Ask | What |
| --- | --- |
| A1 | An owner that is not a tenant: forms gets an authority owner (a global-by-design table keyed by authority, in ADR 0066's cell store), or the engine (schema, versioning rules, `checkAnswers`) is extracted as a library that `services/oversight` runs on its own tables |
| A2 | A `kind` on a form definition: `checklist` first (later module, self-assessment, workforce, mystery) beside the closed `submit.target` list |
| A3 | Checklist item fields and rules: an outcome (met, not met, not seen, n.a.) and how each type maps to one; evidence rule (never, always, when not met); severity and reply days; gate, weight, pillar; standard and clause; guidance per locale; types photo, video (30 s), voice, count, stopwatch, sample, on-file, scan, signature; a condition on academy facts |
| A4 | Modules (core, by sport, by facility, by kind of visit), each versioned, and assembly of a pack as an ordered list of module versions |
| A5 | A frozen assembled snapshot with one id and a content hash: a visit pins it, the phone downloads it with an `etag`; later edits never touch it |
| A6 | Four-eyes publish: a second approver (Oversight's approvals engine is used by `requestPackPublication`) |
| A7 | A diff of two versions before publish |
| A8 | `checkAnswers` extended: per item `outcome`, `needsEvidence`, derived finding (severity, reply days); the pure rules importable by the contract package or a small shared package (the pattern of `./privacy`) |
| A9 | Confirm the split: forms **validates**, Oversight **stores** visit answers, history and amendments (ADR 0027 decision 7 holds) |
| A10 | Locale key rule accepting `fil`, `zh-Hans`, `pt-BR` (regex at `stored-form.ts:24-26`) |
| A11 | A route owner `forms` reachable through Oversight's one base path (a new `RouteService` value beside `oversight`, `identity`, `tenancy`; the Worker's proxy maps per service) |
| A12 | Presence proof as one platform piece: device binding, signed challenge, place check, offline queue; needs a decision record; likely in identity |
| A13 | File purposes `visit_video` and `visit_voice_note` in `services/platform/files` with limits and scan rules (images and PDFs only today) |
| A14 | Notifications: a one-time code to the contact on a licence (public handshake page) and an alert to the duty officer |

## 9. Open questions for the owner

1. **The go for `services/oversight`** (row 21.7) and its placement (an eighth group, recommended). Pending.
2. Can an authority outside the Gulf be served at launch, and from which cell? (ADR 0066; DPIA question 6.)
3. How is an authority billed, and who pays for its Assistant use? (ADR 0066, ADR 0038.)
4. How does the academy's console reach the ACADEMY SIDE and ACADEMY RECORD calls: the same routes with the portal or
   academy session, or a peer API between services? (Decision 1 settles only where the screens live.)
5. Register all 206 proposed error codes, or merge near-duplicates first (build lane, ADR 0063)?
6. Reuse `tenancy.academy_rollups` for the figures or build a second store (ADR 0030 relation)?
7. Generalise `@academorix/audit` from a tenant to an owner id (recommended) or accept a copy of the chain code
   (ADR 0065); retention of authority lines (7 years proposed) and whether an official's name stays after erasure.
8. The DPO's answers: banding of small safety counts, the legal basis per authority, retention, AI processing wording, map
   tiles and the call desk (`apps/academorix/docs/src/internal/policies/dpia-oversight.md`). No real official or figure before the DPIA is signed.
9. Telephony vendor (the contract is vendor neutral) and the in-region map tile provider (the demo's public CARTO tiles
   send officials' viewport and address to a US provider and are not allowed for real use).
10. The ten inspection questions in `OWNER-CHECKLIST.md` (last section); nothing that depends on them is built.
11. Who reads the translations when the language job is reopened (row 21.9).

## 10. Open gaps for the build lane

Found while finishing the web app; each is a fact the front end cannot fix.

- **Identity security-events route**: `GET /authority/security-events` pages by `before`, carries no stable id, role or
  device label; the contract maps it (`securityEventsFromWire`) and the screen shows what arrives. Paging by cursor and a
  device label belong in identity.
- **`OBJECT_STORE_HOST`**: `public/_headers` names the placeholder host; the Worker takes `OBJECT_STORE_ORIGIN` as a
  binding (Content-Security-Policy `connect-src` and `img-src`, and the source of published crests). It is unset until the
  object store has a host, so a signed file link cannot be fetched by the page until the deploy sets it.
- **`/manifest.webmanifest` per host**: the Worker could answer it per host from the sign-in context (name, the authority's
  accent as `theme_color`). Today the installed app's manifest is the default; only the browser bar takes the accent.
- **Two-tab outbox leader**: two tabs of the inspector app each run an outbox engine over the same device vault; the
  server's idempotency makes this safe but wasteful. A leader election (Web Locks) is not built.
- **`Idempotency-Replayed` channel**: the app reads the header through a wrapper of the adapter's `fetch`
  (`lib/backend.ts`, `observeReplays`) to say "Already done". The fixture sets no such header, so the line is exercised
  only against the mock server and a real server; the header must be exposed through the proxy.
- **Per-figure partial reads** (section 7, item 6): the overview and the wall have no per-figure call.
- **Portal `listPortalCases` is paged** (18 Nov): it answers a `Page<PortalCase>` (`items`, `nextCursor`, `total`) from
  `?cursor=&limit=` like every other list; the portal's case list loads more with the foot's "Load more".
- **`GET /public/sign-in/context` carries no `indexing`**: until identity adds the authority's choice, every host is
  `noindex` (the public register cannot be listed).
- **The sign-in host's authority invitation page** (`/authority-invite`, `/authority-invitation`) is built (ACA-2998 F22, spec
  11.2): the Worker's `/auth/invitation` and the emailed link land on it. Open: a passkey step on that page.
- **A passkey step-up** (`POST /identity/me/step-up/passkey`) does not exist: a passkey-only official cannot satisfy
  `step_up_required` (it takes an authenticator code; otherwise `identity_step_up_no_factor`).
- **The server half of the portal door**: the Worker's portal-host hand-off and identity's portal session (decision 2).
- **No `extendSession`** on a real server: the "Keep working" notice makes a request instead (any request touches the idle
  timer at most once a minute).
- **Single sign-on, SCIM and the directory test were never run against a real provider**; the instance has none.
- `figentra.yaml` of the app still says "Beta demo SPA on sample data" and `compliance: { pii: none }`, true of the demo
  only.

## 11. What is NOT built

- **The inspection spine**: checklist kinds and packs from modules, answer types beyond what exists, presence proof and
  the sixteen presence cases, visit mode and time accounting, "+ Add", handshake, mystery visits, close and review, the pack
  builder and four-eyes publish (`OVERSIGHT-INSPECTION-IMPACT.md` waves 1 to 8 and 10). The inspector app on the web
  works with the contract as it is.
- **The Oversight mobile app** (`apps/oversight/oversight-mobile`, milestones M0 to M5; plan `OVERSIGHT-MOBILE-PLAN.md`). The web
  inspector app is installable and works offline; the phone app, Face ID presence proof and native attestation are not
  started.
- **Translations**: only English and Arabic exist (8,227 keys each). The other thirteen of the fifteen languages show
  English until the owner commissions the run; each must reach 90% to be offered and carries a Beta chip until read by a
  native speaker (row 21.9).
- Real map tiles in the authority's region, crests as signed files, the DPIA's sign-off, a deployed Worker (it was run under
  Node and with `wrangler deploy --dry-run`, not under `wrangler dev` or on Cloudflare), CI and deploy wiring (the build
  lane's, see `apps/academorix/docs/src/internal/oversight/handoff-note.md`).

## 12. What only the server can do (the real-use gate, 18 Nov 2026)

The demo adapter cannot make these true; each is a requirement for `services/oversight`, written here so nobody believes
the fixture already does it. No authority uses Oversight with real data until the lead has closed the gate in writing.

- **Device proof and attestation.** A stamp's signature, the device's key and its attestation are self-reported in the
  demo (the demo's simulated proof is installed only in a demo build, `apps/oversight/oversight/src/functions/demo/device-proofs.function.ts`). The
  server verifies the platform attestation (App Attest, Play Integrity, or a WebAuthn attestation statement) when a device is
  bound, stores the verified result (never "ok" for a missing one), and checks each stamp's assertion against the bound
  public key. The presence lock may be switched on only when this exists (`VisitRules.deviceProof` is `device`, the
  refusal is `simulated_proof_only`).
- **Handshake codes and tokens.** The demo derives the academy's public token and one-time code from the handshake id so the
  tests can predict them. The server derives them from a secret it holds (HMAC over the handshake id and a rotating step),
  so the inspector's phone cannot confirm for the academy, rate-limits lookups per academy, and expires the code.
- **The academy's receipt.** The demo lets the academy sign "Received" at any time and records a fixed assurance. The server
  binds the receipt to the findings it covers (their ids and a hash), accepts it only for a visit that has left the site or
  is being closed, and records the assurance the academy's sign-in really gave.
- **Encryption of the inspector's offline queue.** Built on the app side (27 Nov, one outbox): the phone keeps the unsent
  items, notes, photos, visit packs and the day only in the encrypted device vault (`apps/oversight/oversight/src/functions/outbox-vault.function.ts`
  over `@academorix/oversight-api/device-vault`, AES-256-GCM per entry under `getInspectorDeviceKey`); the IndexedDB queue
  is gone. Another official's sealed items stay at most 14 days (`FOREIGN_UNSENT_MAX_DAYS`, assumed). Server side built
  (ACA-860): `services/oversight` draws each inspector's key at random, keeps it sealed under
  `OversightDeviceKeyEncryptionKey`, rotates it every 30 days and hands the retired key as `previous` for 14 days so the
  device re-seals (`rekeyDeviceOutbox`); a daily job deletes spent keys. The design: The server gives each signed-in official a data key for the
  session (wrapped with the passkey's PRF output or held by the server and sent on sign-in), the app seals each row and
  photo with AES-GCM under it and keeps no key in storage after sign-out; a different official on the same phone then
  cannot read the first one's rows at all. This is the requirement of the real-use gate (lead's verdict W10).
- **Time and order.** The server's receive time is the time a record can be relied on (`IncidentRecord.receivedAt`); the
  device's own time is kept beside it and never later than it.
- **Rules that the demo only states.** Reassignment after a conflict or a "cannot make it", the notice after repeated
  attempts, single-use proof pictures attached to their stamp or exception, and manager approval of every extra device are
  stated in the contract; the server enforces them and the audit records who did what.
