# @academorix/oversight-api — agent rules

Read `README.md` and `docs/specs/oversight-api.md` first.

1. **Contract first.** A screen need becomes a typed call in `src/contracts/`, then a fixture
   implementation, a hook, a spec row and a contract test. Never a shortcut in an app.
2. **The authority, the official, reach and permissions come from the session.** No request
   carries an authority id, a role or a permission. Outside reach answers `not_found`, with the same
   message as an id that does not exist.
3. **Privacy is the server's.** Counts of children are `Count`, rates `Rate`, per-academy safety
   counts `BandedCount`. The rules are one pure, dependency-free module, `src/privacy/` (export
   `@academorix/oversight-api/privacy`: suppression, reach, `holdsAPerson` / `refuseAPerson`), which the fixture
   imports and `services/oversight` imports too (ADR 0010): never copy a rule into either. The export guard
   (`assertExportable` / `exportViolationOf`) and the wire reach (`reachGrantOf`, the sign-in session's
   `{ allReach, officeIds, areaIds, sports }`) are in it. The approvals state machine is the same kind of module,
   `src/approvals/` (`@academorix/oversight-api/approvals`: steps, different approvers, expiry, the decision's
   transition, applied once); the fixture keeps the store and applies the governed actions. The fixture
   suppresses with `privacyFor(profile)` after cutting to reach.
   No response of level A to C may carry a field that could hold a child's identity.
3a. **Sports are the domain registry's.** `SportKey` is `@academorix/domain`'s type (`generic`, not
   "other", is the fallback) and `SPORT_KEYS` / `NAMED_SPORT_KEYS` (`src/sports.ts`) are the only lists:
   no screen, filter or fixture writes its own, and nothing branches on a sport's name. `sports.test.ts`
   holds the list to `SPORTS` and the catalogue's `oversight.sport.*` names to the list.
4. **No jurisdiction's word outside `src/fixture/authorities.ts`.** No country, kind of area,
   national identity scheme, currency or emergency number in a contract type, a hook or another
   fixture file: they come from the authority's `JurisdictionProfile`. A contract test scans for them.
5. **Sample data only.** Invented authorities, officials and academies. Never a real government
   body's name, logo or colours, never a real official, never a child's name, never a picture of
   a child. An adult's `picture` is a portrait of the fictional cast or a drawn character, as a
   path under `/people/` set in `src/fixture/authorities.ts` only (`world.pictureOf`).
6. **The demo extension is not the contract.** `api.demo` exists on the fixture adapter only.
7. **Writes** carry an idempotency key (added by `useOversightWrite`) and replay on the same key.
   The key belongs to the **intent**, not to the press: a form calls `useIntentKey()` when it opens
   and passes `mutate(input, { intentKey })`, so a retry after a failure nobody saw replays the first
   attempt instead of writing twice (the hook renews the key after a success and on `reset()`; a sheet
   that is closed mounts a new one next time). A caller that passes nothing gets a fresh key per
   call. A failed write never consumes the key (`docs/specs/oversight-api.md` 7.4).
7a. **Calls are cancellable and editable records carry a revision.** Every call takes
   `options?: { signal }` as its second argument (`useOversightRead` passes react-query's signal,
   `mutate(input, { signal })` passes one to a write); an aborted call rejects with `CancelledError`,
   which is not an `ApiError`, is never retried and is never shown as a failure. A read of an editable
   record carries `revision`; its write sends it back and a stale one answers `aborted` with reason
   `stale_revision` (7.5). Lists that page with a cursor are read with `useOversightInfiniteList`
   (cursors are opaque: never read or build one). The server owns a list's order, filter and totals:
   a list call that a screen would otherwise sort, narrow or add up takes an additive `sort` / `order`
   / filter input or answers the figure (`total`, `owners`, `notOnMap`, `openTotal` ...), with the
   fixture, the route table, `pnpm gen:spec` and a test for both authorities (apps/oversight rule 13).
7d. **A result that holds a named record, a secret or a signed link is never cached.** The calls of
   `WITHHELD_CALLS` (`src/core/withheld.ts`) are withheld from react-query's mutation cache by
   `useOversightWrite` and `useAuthCall` themselves (`gcTime: 0`, the cache is given nothing, the answer
   reaches the screen in `mutate`'s callbacks, from `mutateAsync` and in `data`, which `reset()` and the
   screen's end drop). A new call of that kind goes in the list; `react.withheld.test.ts` checks the cache.
7e. **A failure is the platform's error, not our own envelope.** `errorToWire` / `apiErrorFromWire`
   (`src/core/errors.ts`) speak Encore's error JSON, `{ code, message, details }`, with the stable code in
   `details.fields[code]`; the `reason` word a screen switches on travels as a code of the platform's catalogue
   (`OVERSIGHT_REASON_CODES`, `src/core/reason-codes.ts`: the platform's own where it has the meaning, else
   `oversight_<reason>`, listed in `docs/specs/oversight-error-codes.md` for the build lane to register). A new
   reason is added to `OVERSIGHT_REASON_FAMILIES` (a test fails otherwise) and to that document. Statuses are
   Encore's: `failed_precondition` is 400, a stale revision `aborted` 409, never 412.
7b. **Bytes never travel in a call.** A file is sent to a signed URL (`createUpload`, `uploadBytes`,
   `completeUpload`) and every other write names it by `fileId`; a download is a signed URL that works five
   minutes (`createDownload`, `fetchDownload`, recorded); a brand image to draw (logo, tab icon) is `createPreview`: a minute,
   not recorded as a download, other purposes `not_previewable`, withheld like every signed link; a visit's photos are
   read as `photoList` objects (`name`, `fileId?`, `state`), the upload's scan is the person check (no `checkVisitPhoto`); a server-made export is a job (`requestExport`, polled, then
   `createExportDownload`). A call that logs an opening (`open*`) is a write of the registry, never a GET.
   A delivery state moves on the server's clock; `retryDelivery` asks again for a failed one (`docs/specs/oversight-api.md` section 8).
7c. **A governed write may be held for approval.** `issueCaseStep`, `approveRequest`, `saveStandardChange` and
   `requestPackPublication` answer `CaseView | PendingApprovalAnswer` (and so on): tell them apart with
   `isPendingApproval(answer)`, never by field names. A held write applies nothing; the approvers decide through
   `decideApproval`, and the engine applies the original once (`docs/specs/oversight-api.md` section 9). The fixture has
   it off unless `approvalsEnforced` (tests) or `setDemoApprovals`; a test of a flow that must apply at once wraps the
   answer in `applied()` (`src/approvals-test-kit.ts`).
8. Query keys and idempotency keys are built in `src/react/hooks.ts` only.
9. No import from `services/`, `apps/` or another package's `src/`.
9a. **Officials never use passwords** (owner, 16 Nov 2026; ADR 0057). `AuthMethod` is `sso | passkey`; an e-mailed code only
   enrols or recovers a passkey on the sign-in host (`passkey_enrolled`, no session); a step-up takes a second-factor code only
   (`completeStepUp({ code })`); single sign-on and SCIM never make or change an administrator and never lift a suspension
   (`src/fixture/directory-rules.ts`); the authority principal has no tenant. The sign-in conversation is the identity
   provider's (`providerSide` in the route table): the fixture plays it for the demo, the HTTP adapter maps none of it and offers
   `buildSignInRedirect`. The public `getSignInContext({ host })` is presentation-safe; the whole profile is `getSession().profile`.
10. **A 401 means signed out, and only a 401.** A refused sign-in (locked, expired or used invitation,
   not an official, SSO failed, unknown host) is an `AuthStep` answer, never `unauthenticated`. The
   session says why it ended in the 401's reason (`session_expired`, `session_idle`, `session_revoked`).
   The demo's idle lifetime moves on a write (and on `extendSession`, which is demo only: a real server has
   no keep-alive, any request touches the realm's idle timer at most once a minute), never on a read. A call that needs a fresh step-up answers `reauth_required` (table
   `OVERSIGHT_STEP_UP`); the demo's sign-ins count as fresh until a screen completes a step-up
   (`docs/specs/oversight-api.md` 7.8).
11. **The route table is the source of truth for HTTP.** A new call (or a change to its input) needs its
   `RouteSpec` in `src/http/routes.ts` (verb, path with `:param` names that are fields of the input, where each field
   travels, level, who, session, step-up, success status, `service` (`oversight`, `identity` or `tenancy`: who owns the route),
   `providerSide`, `note`), then `pnpm --filter @academorix/oversight-api gen:spec`
   to regenerate the section 4 tables of `docs/specs/oversight-api.md`, `docs/specs/oversight-api.openapi.json` and
   `src/http/schemas.generated.json`, and commit them. `src/contract.spec-drift.test.ts` fails when the table, the
   contract, the step-up and writes registries, a generated file or a fixture `ApiError` reason missing from the spec
   disagree. A read is a `GET` unless it is listed in `OVERSIGHT_READ_EXCEPTIONS` with its reason. Never edit a
   generated table or JSON file by hand. The generator reads the TypeScript types with the compiler API (no extra
   dependency); keep a contract type plain (interfaces, unions, `Page<T>`, records) so its schema stays exact.
12. **The mock server answers the HTTP form from the fixture** (`src/http/mock-server.ts`, `createMockServer`,
   `createMockFetch`, not part of the `./http` entry the app bundles). The HTTP adapter's tests run against it and
   `services/oversight` mirrors it; error answers go through `errorToWire`, the inverse of `apiErrorFromWire`. It answers
   `ETag` / `304` on `getExport`, takes a `basePath` (`/api`), and `inject(method, error)` makes a call fail.
13. **The HTTP adapter is generic: it has no body per call.** `src/http/adapter.ts` builds every call from its `RouteSpec`
   (`buildRequest`), `src/http/transport.ts` sends it (headers per verb, request id, timeout and abort, the status map
   through `apiErrorFromWire`, `202` / `204` / `304`, the 401 callback once per burst). A new call is its route and nothing
   else; never write a method of the adapter by hand. The transport owns the retry of a `GET` (once by default, at most twice;
   never a write) and marks what it owned `retryHandled`, which `isRetryableError` refuses, so the two layers never multiply
   (7.7). The adapter never reads, stores or sends a token (the cookie is the browser's), and puts nothing but the ticket's
   own headers on a signed object-store URL. `api.demo` is `null`; `demoOnly` calls reject with `NotAvailableError`, and so do the `providerSide` calls of the sign-in conversation
   (`NotAvailableError("provider-side")`): the adapter offers `buildSignInRedirect({ host, returnTo })` (the sign-in host's address
   with `return`, `state` and the PKCE challenge; `src/http/signin-redirect.ts`, pure) instead. Every route reaches its service through the
   one base path (`/api`, the host's same-origin proxy Worker).
14. **Parity is a test, not a hope.** `src/http.parity.test.ts` makes every call of the contract through the adapter and the
   mock server and compares the answer with the same call on an identical fixture world (`http-parity-inputs.ts` has the
   input of each call, built on both worlds; `http-parity-kit.ts` the worlds and sessions). A new call needs its entry (the
   test fails for a call that is not answered the same, and for one that was never driven); a call made differently by two
   worlds on purpose is scrubbed in `http.parity.test.ts` (`unrandom`) or its entry's `scrub`.

15. **The inspection spine is additive and its answers are assumptions.** Checklist packs, typed answers, the proof of presence,
   visit mode, the handshake and mystery visits (`docs/specs/oversight-api.md` section 12, `docs/oversight/INSPECTION-WAVE-1.md`)
   keep the older calls working (`answerChecklistItem`, `startVisit`, `recordFinding`, `closeVisit`, `planInspection` and
   `InspectionKind` take only additive fields). The pure rules (the nine kinds, assembling a pack, what an answer means, the
   stamp's verdict, the handshake code, time accounting) are `src/checklist/` (`@academorix/oversight-api/checklist`): never copy a
   rule into the fixture or a screen. The ten owner questions are answered in `INSPECTION_ASSUMPTIONS` (`contracts/visit-kinds.ts`)
   as "assumed, owner to confirm"; flipping one is changing that constant or one fixture rule, never a shape. A mystery visit is in
   no list of visits and no academy-side call before the reveal; no spine call takes or returns a child (counts are of adults or
   equipment, an incident is kinds and roles, a worry about a child takes no text), and a biometric is never sent or stored.
   Wave 4 (`docs/oversight/INSPECTION-WAVE-4.md`): a bound device is read only within reach (`fixture/presence-reach.ts`
   `officialInReach`; an authority-wide `listBoundDevices` lists the officials whose reach meets the caller's, and `approveRebind`
   of one outside it is `not_found`), `getVisitExceptionCounts` counts exceptions by kind, `VisitException.detail` carries
   `proposalId` and the asked-for `reason`, and `VISIT_RULES_LIMITS` is the range of every number of `VisitRules`.

16. **The server's enforcement is one pure entry** (IN-8 / OV-5, `src/enforcement/`, `@academorix/oversight-api/enforcement`;
   BACKEND-BRIEF.md section 12): the attestation verdict at binding from App Attest, Play Integrity or WebAuthn claims
   (`judgeAttestation`, never `ok` for a missing one; a browser stores `not_applicable`), the stamp's signed message and the
   checks around its signature (`stampAssertionMessage`, `checkStampAssertion`: challenge, device, key id, counter;
   `verifyDeviceAssertion` is the WebCrypto P-256 check), self-reported device proofs read one way only (`serverSignalsOf`
   drops the phone's own attestation, `cappedAssuranceOf`), the receipt bound to its findings by SHA-256 (`checkReceipt`:
   once, after the visit left, the list the academy saw, the session's assurance), the presence and visit rules
   (`startRefusalOf`, `lockRefusalOf`, `inARowDecisionOf`, `attemptOutcomeOf`, `keptDeviceTimeMs`) and the routing of an
   incident (`INCIDENT_ROUTES`: a worry about a child goes to the safeguarding desk with no detail; `dutyOfficerAlertedOf`
   says "alerted" only when a record waits for the duty officer). `services/oversight` imports it; the fixture routes
   incidents with it. No demo proof is reachable from it (`demo-proofs.guard.test.ts`).

## Known gaps

Open work is tracked only in `REMAINING-TASKS.md` section 21 (rows 21.1, 21.2, 21.3, 21.7); this says how the package behaves today.

- The HTTP adapter is built and tested against the mock server (`http.*.test.ts`), not against `services/oversight`, which
  does not exist. When it does, the shared suite of Wave 5 runs against it and any drift is fixed there.
- The mock server has no rate limit of its own (the fixture's limits apply) and one world instead of many sessions. A
  sign-in sets one cookie for one world; `inject` is the way to a 429, 503 or 401.
- The sign-in screens use `startSignIn` on the fixture; over HTTP they redirect with `buildSignInRedirect`. The conversation
  (`beginSignIn`, `completeSignIn`, passkey, second factor, invitations) is the identity provider's: the fixture plays it for the
  demo, the adapter does not map it, and the screens for it (the unknown-host page aside) are the sign-in session's. The
  `answerAsIdentityProvider` and other `demo.*` calls do not exist over HTTP.

## PII

| Data | Where | Notes |
| --- | --- | --- |
| Sample officials (invented adults: name, initials, role, picture) | `src/fixture/authorities.ts` | fake; shown on their own authority's screens only. The picture is a generated portrait of the fictional cast or a drawn character: no real person |
| Sample academies (invented: name, branches as places, licence numbers) | `src/fixture/authorities.ts`, `src/fixture/base.ts` | fake; places are branches and town centres, never a home |
| Academies added in the demo (name as typed, area, sports, reporting route, application number, the official who added it) | `src/fixture/academies-added.ts`; the app's `localStorage` | fake; an applicant with no score, athletes or branch; the audit line carries the application number, never the name; cleared by "Reset demo data" |
| Notes for officials on an academy's activity (text as typed, who, when) | `src/fixture/academy-notes.ts`; the app's `localStorage` | fake; only officials read it, the academy never; the server refuses a reference to a child, an email, six digits or more and a date of birth (a name cannot be recognised); the audit line carries the licence number, never the text; cleared by "Reset demo data" |
| Sample academy staff (invented adults: name, role, credential statuses and dates, four characters of a reference) | names in `src/fixture/authorities.ts`; roles and credentials in `src/fixture/academies-data.ts` | fake; level B, adults only; a background check is a status, never its result |
| Sample cases (timeline, the official's reason for a step, a fine as reference + integer minor units) | `src/fixture/cases-data.ts`; steps issued and cases opened in the demo (grounds as typed, the opener, the owner) in the app's `localStorage` | fake; a case never names a child; reasons and grounds typed in the demo stay on the device; the audit line of an opening carries the case's number, never the grounds |
| Appeals (grounds as a sample sentence or as typed in the demo, documents by name only, committee, hearing, decision with its reasons and each member's confirmation) | `src/fixture/cases-data.ts` and `appeals-data.ts`; what is done in the demo in the app's `localStorage` | fake; an appeal never names a child; the academy reads the reasons word for word |
| Participation figures (athletes by sport, age band, gender and place; girls' share; retention by area) and the swimming pathway (stages, squads, coaches, nominations as masked references `ATH-•••• 2290`) | `src/fixture/participation-data.ts`, `participation.ts` | fake; every count of children is a `Count`, suppressed by the server; a nomination is a reference, never a name |
| Call centre log (complaints: topic, relation, who, when, the callback number masked; unlicensed operators; safety calls as a time and a count) | the app's `localStorage` once logged in the demo | fake; no text and no number as typed is kept; no child's name exists |
| Calls on the desk (a call's id, state, times, the caller's number masked, the agent, what was logged on it as counts and complaint references) | `src/fixture/calls.ts`, `ops-state.ts`; the app's `localStorage` | fake; the calls are the fixture's script on its clock; a number is kept masked and no name exists; a safety call is a time and a count and links to its call |
| API keys (name, scopes, SHA-256 of the secret, its first characters, times, who made and revoked it) | `src/fixture/api-keys.ts`, `ops-state.ts`; the app's `localStorage` | fake; **the secret is made at run time, answered once and never kept or written in any file**; the sample keys' secrets are unknown to everyone; no read carries the secret or the hash; `useCreateApiKey` / `useRotateApiKey` withhold the answer from the mutation cache (`gcTime: 0`, `WITHHELD_CALLS`): the secret lives only in the screen's `mutate` callback, the promise of `mutateAsync` and the hook's own `data` until `reset()` or the dialog closes |
| Directory connection (protocol, metadata address or file, attribute and group mapping, last sync counts) and added connections' states | `src/fixture/directory.ts`, `customconnections.ts`, `ops-state.ts` | fake; no directory is contacted; a test answers shapes and counts, never a person's value; an attribute for an identity number, phone or photo is refused; provisioning errors are references only |
| Boundary imports (file id and name, shape counts, findings by shape number) | `src/fixture/boundary-import.ts`, `ops-state.ts` | fake; places, never a person; the file's bytes stay in the object store's memory |
| Registration applications (academy name as typed, sports, area, contact role, the officials' reasons and requests, timeline) | `src/fixture/applications.ts`, `academies-added.ts`, `ops-state.ts`; the app's `localStorage` | fake; an academy is named, never a person (`refuseAPerson`); the audit line carries the application number only; cleared by "Reset demo data" |
| Assistant runs (the answer's catalogue keys, who started it, when, where from as a route) and the change feed (the method of each write, a time) | `src/fixture/assistant.ts`, `live.ts`, `ops-state.ts` | fake; **the question is kept nowhere**; a change carries no record, only its kind and the roots it makes stale |
| Sample academy owners (invented adults: name, initials) | `src/fixture/authorities.ts` (`owners`) | fake; named on a record request they shared or refused, and as the portal's signed-in owner |
| Named record requests (who asked, who approved, the reason, the scope line an official typed) | `src/fixture/requests-data.ts`; requests, decisions and openings made in the demo in the app's `localStorage` | fake; level D. A request names an academy, an official and a record, never a child. A reason or scope typed in the demo stays on the device |
| Shared records (incident report, session register, staff credential, complaint) | built in `src/fixture/requests.ts` | fake; a child is a reference (`ATH-•••• 7731`) at every scope, with no field for a name; adults on duty are sample staff; medical details are never part of a record. Answered to the request's asker and approver only, until its end; `useRequestView` keeps nothing (`gcTime: 0`) and `useOpenRequestView`, the write that opens it, withholds its answer from the mutation cache (`gcTime: 0`; `WITHHELD_CALLS` in `src/core/withheld.ts`, which also covers evidence document pages, signed links and single-use sign-in handles) |
| Safeguarding figures by academy (counts of alerts and times), and whether the academy's lead was contacted about an overdue triage (who, when) | `src/fixture/safeguarding.ts`, `lead-contact.ts`; the contact made in the demo in the app's `localStorage` | fake; sent to the role with `viewSafeguardingByAcademy` only; no case, category, note or name exists in the fixture, and the drafted message holds times and a count only (nothing is sent, nothing of it is kept) |
| Portal report (an academy's own counts by age band and gender, staff and incident counts, who signed) | the app's `localStorage` once sent in the demo | fake; counts only. A submission with a field that could hold a person is refused whole and nothing of it is kept |
| Alerts (rule, figures, assignee, a written reason to dismiss) | `src/fixture/alerts-data.ts`; what is done in the demo in the app's `localStorage` | fake; a safeguarding alert is a row that exists, never its academy, for anyone but the safeguarding role; an alert never names a child |
| Evidence a sample academy sent (document names, a reviewer's decision and reason) | `src/fixture/evidence-data.ts`; decisions made in the demo in the app's `localStorage` | fake; documents are names and hashes, never files; opening one is a recorded signed link the fixture only answers |
| Field visits (answers, findings, photo names, the report and its signature) | `src/fixture/field-data.ts`; what the inspector does in the demo in the app's `localStorage` | fake; a photo is the file name of a place, refused by the fixture when it could show a person; no child is named |
| Quick notes (the inspector's words on a visit, one photo of a place, saved time) | `src/fixture/quicknote.ts`, `quicknote-data.ts`; notes made in the demo in the app's `localStorage` | fake; the inspector's own words, never a child's name (the app says so; no field can hold one); a photo that may show a person is refused; read back to its inspector only |
| Access, audit and settings (invitations to sample addresses at the authority's example domain, delegations, audit lines, asks for a branch location (academy, official, day), brand drafts with the name and size of each chosen logo file (never the image), links to other systems) | `src/fixture/admin-state.ts`, `access.ts`, `audit.ts`, `settings.ts` | fake; an address is `first.last` at the sample domain; no real inbox exists; audit lines carry ids and counts, never a typed reason's person |
| Beta gate and pilot set-up (the sample invitation code and its masked form, a request's reference, saved steps, the quote) | `src/fixture/onboarding.ts`, `authorities.ts` (`onboarding`) | fake; nothing is sent; the code opens the demo only and is read by its letters and digits, a dash or a space between its groups does not matter |
| The academy's side (sample owner and admin, what they shared, replied to, asked about or withdrew) | `src/fixture/academy-side.ts`; the demo's choices in the app's `localStorage` | fake; replies and photos carry no child; a named record request an academy shares moves the officials' request with it |
| Assistant questions | nowhere | a free question is matched and answered in memory; it is not stored and is sent to no service |
| Children | nowhere | the fixture holds counts only; no child's name, date of birth or record exists in this package |
| Reports as documents (`getReport`) and schedules of a report (recipients as officials, roles or shared mailbox addresses, cadence, format, editions, who scheduled; what was changed on one) | `src/fixture/reports-docs.ts`, `reports.ts`; schedules in the app's `localStorage` | fake; every count of children is a `Count` / `Rate` suppressed by the server with the participation rules, safety is counts and times, adults only in the staff reports; no field can hold a child's name. A mailbox is at the authority's own sample domain and the fixture refuses an address that names a person (`holdsAPerson` on its local part), one for the safeguarding report and one at another domain; a delivery shows it with its middle hidden. A schedule, a change to it (on its revision) and a send now are writes that replay on their key, send nothing and are cleared by "Reset demo data" |
| Sessions, half-done sign-ins, passkeys, invitations, locks and the portal's session (device kind, browser and system as the server read them; a passkey's id and name; times) | `src/fixture/auth-data.ts` (`FixtureState.auth`); the app's `localStorage` once signed in the demo | fake; never an address, a cookie value, a public key or a real device; the sample codes and invitation tokens are public and fixed (`getDemoAuthSamples`); audit lines carry no code and no device; cleared by "Reset demo data" |
| Uploaded files, export files and the state of sends (file names, sizes, SHA-256, scan state, export jobs, deliveries with a masked address) | `src/fixture/files-data.ts`, `files.ts`, `exports.ts`, `deliveries.ts`; the object store's bytes in memory only | fake; a facility photo that marks a person is refused; an export is cut to reach and suppressed like the screen and a guard refuses a named child or an uncut small count; an address in a delivery is shown with its middle hidden; cleared by "Reset demo data" |
| Demo state (which sample official is signed in, which authority) | the app's `localStorage`, key `academorix.oversight.demo.v1` | fake ids only; cleared by "Reset demo data" |
| Bound devices (name, kind, platform, a key id, state, attestation verdict, last use) and rebind requests | `src/fixture/spine-data.ts`, `presence.ts`; the app's `localStorage` | fake; **no biometric data**: a device is a name and the id of a key the demo never holds; a bound phone and browser exist for each sample inspector; cleared by "Reset demo data" |
| Push devices of the phone app (platform, app version, language, registered and last seen; the token only as its SHA-256) | `src/fixture/mobile.ts`, `FixtureState.pushDevices`; the app's `localStorage` | fake; the fixture sends nothing; no answer, log or audit line carries the token (it travels in a body, never a URL); a token another official registers moves to them and the first device is gone; cleared by "Reset demo data" |
| The phone's sync delta (`syncPull`: the caller's visits, today's packs, approvals waiting for them) | built from the fixture's own reads; cursors in memory only | fake; the same records `getInspectorHome`, `getVisitPack` and `listApprovals` answer to the caller, never another; no record holds a child; a cursor is the caller's own (another official's answers `reset`) |
| Proof stamps (kind, place state, distance, accuracy, flags, assurance, device and server times) and one-time challenges | `src/fixture/spine-data.ts`, `presence.ts`; the app's `localStorage` | fake; read at an event only, never a trail; a position is not kept: only the distance to the outline and the accuracy; a mystery visit's stamps are kept apart |
| Pinned packs, typed answers with their changes, evidence records, samples (masked references of adults' files), amendments | `src/fixture/spine-data.ts`, `packs.ts`, `checklist-packs.ts` | fake; items are adults, equipment and places: no field can hold a child; a text answer, a note and a reason refuse a person; evidence is a file of a place with its fingerprint |
| Visit events, pauses and the time analysis (device time, server time, out-of-app seconds) | `src/fixture/spine-data.ts`, `visit-mode.ts` | fake; about an adult at work: the inspector reads only time on site, the office the rest; kept 12 months; a reference is a key, never words |
| Exceptions (place proposals, attempts, closures, refused entries by role and an optional name as given, start approvals, conflicts, help requests, immediate measures) | `src/fixture/spine-data.ts`, `presence.ts` | fake; roles, not people (a name as given is an adult's, optional, short and refuses a person); a supervisor's code is made at run time and works once |
| Incidents (kind, what was done, roles, an age band, a group key, where, when; the fact and time of a statutory report) | `src/fixture/spine-data.ts`, `visit-mode.ts` | fake; **no name, no picture, no text for a worry about a child**; the content of such a report is not here |
| Handshakes (a seed, a public token, who stood for the academy by role and name as given, the time) and receipts | `src/fixture/spine-data.ts`, `handshake.ts` | fake; the seed is made at run time and never shown by a read; the official's approved photo is shown on the academy's screen only; the one-time code of the public page is derived, nothing is sent |
| Mystery visits (academy, scenario, window, inspector, stamps, answers, findings count, reveal) | `src/fixture/spine-data.ts`, `mystery.ts` | fake; restricted: in no list of visits, no academy page, no audit line that names it; yes or no and outcome items only |
| Review decisions and the rules for visits (margin, attempts, sample, reveal days, in-a-row limit, the lock) | `src/fixture/spine-data.ts`, `visit-mode.ts` | fake; flags never reach the academy; the lock is off until turned on |
