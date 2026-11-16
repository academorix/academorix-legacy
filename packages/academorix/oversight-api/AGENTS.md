# @academorix/oversight-api — agent rules

Read `README.md` and `docs/specs/oversight-api.md` first.

1. **Contract first.** A screen need becomes a typed call in `src/contracts/`, then a fixture
   implementation, a hook, a spec row and a contract test. Never a shortcut in an app.
2. **The authority, the official, reach and permissions come from the session.** No request
   carries an authority id, a role or a permission. Outside reach answers `not_found`, with the same
   message as an id that does not exist.
3. **Privacy is the server's.** Counts of children are `Count`, rates `Rate`, per-academy safety
   counts `BandedCount`. The fixture suppresses with `privacyFor(profile)` after cutting to reach.
   No response of level A to C may carry a field that could hold a child's identity.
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
   (cursors are opaque: never read or build one).
7b. **Bytes never travel in a call.** A file is sent to a signed URL (`createUpload`, `uploadBytes`,
   `completeUpload`) and every other write names it by `fileId`; a download is a signed URL that works five
   minutes (`createDownload`, `fetchDownload`); a server-made export is a job (`requestExport`, polled, then
   `createExportDownload`). A call that logs an opening (`open*`) is a write of the registry, never a GET.
   A delivery state moves on the server's clock; `retryDelivery` asks again for a failed one (`docs/specs/oversight-api.md` section 8).
8. Query keys and idempotency keys are built in `src/react/hooks.ts` only.
9. No import from `services/`, `apps/` or another package's `src/`.
10. **A 401 means signed out, and only a 401.** A refused sign-in (locked, expired or used invitation,
   not an official, SSO failed, unknown host) is an `AuthStep` answer, never `unauthenticated`. The
   session says why it ended in the 401's reason (`session_expired`, `session_idle`, `session_revoked`).
   The idle lifetime moves on a write and on `extendSession` (the app calls it only when the person
   acts), never on a read. A call that needs a fresh step-up answers `reauth_required` (table
   `OVERSIGHT_STEP_UP`); the demo's sign-ins count as fresh until a screen completes a step-up
   (`docs/specs/oversight-api.md` 7.8).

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
| Sample academy owners (invented adults: name, initials) | `src/fixture/authorities.ts` (`owners`) | fake; named on a record request they shared or refused, and as the portal's signed-in owner |
| Named record requests (who asked, who approved, the reason, the scope line an official typed) | `src/fixture/requests-data.ts`; requests, decisions and openings made in the demo in the app's `localStorage` | fake; level D. A request names an academy, an official and a record, never a child. A reason or scope typed in the demo stays on the device |
| Shared records (incident report, session register, staff credential, complaint) | built in `src/fixture/requests.ts` | fake; a child is a reference (`ATH-•••• 7731`) at every scope, with no field for a name; adults on duty are sample staff; medical details are never part of a record. Answered to the request's asker and approver only, until its end; `useRequestView` keeps nothing (`gcTime: 0`) |
| Safeguarding figures by academy (counts of alerts and times), and whether the academy's lead was contacted about an overdue triage (who, when) | `src/fixture/safeguarding.ts`, `lead-contact.ts`; the contact made in the demo in the app's `localStorage` | fake; sent to the role with `viewSafeguardingByAcademy` only; no case, category, note or name exists in the fixture, and the drafted message holds times and a count only (nothing is sent, nothing of it is kept) |
| Portal report (an academy's own counts by age band and gender, staff and incident counts, who signed) | the app's `localStorage` once sent in the demo | fake; counts only. A submission with a field that could hold a person is refused whole and nothing of it is kept |
| Alerts (rule, figures, assignee, a written reason to dismiss) | `src/fixture/alerts-data.ts`; what is done in the demo in the app's `localStorage` | fake; a safeguarding alert is a row that exists, never its academy, for anyone but the safeguarding role; an alert never names a child |
| Evidence a sample academy sent (document names, a reviewer's decision and reason) | `src/fixture/evidence-data.ts`; decisions made in the demo in the app's `localStorage` | fake; documents are names and hashes, never files; opening one is a recorded signed link the fixture only answers |
| Field visits (answers, findings, photo names, the report and its signature) | `src/fixture/field-data.ts`; what the inspector does in the demo in the app's `localStorage` | fake; a photo is the file name of a place, refused by the fixture when it could show a person; no child is named |
| Quick notes (the inspector's words on a visit, one photo as a file name of a place, saved time, whether it waits on the device) | `src/fixture/quicknote.ts`, `quicknote-data.ts`; notes made in the demo in the app's `localStorage` | fake; the inspector's own words, never a child's name (the app says so; no field can hold one); a photo that may show a person is refused; read back to its inspector only |
| Access, audit and settings (invitations to sample addresses at the authority's example domain, delegations, audit lines, asks for a branch location (academy, official, day), brand drafts with the name and size of each chosen logo file (never the image), links to other systems) | `src/fixture/admin-state.ts`, `access.ts`, `audit.ts`, `settings.ts` | fake; an address is `first.last` at the sample domain; no real inbox exists; audit lines carry ids and counts, never a typed reason's person |
| Beta gate and pilot set-up (the sample invitation code and its masked form, a request's reference, saved steps, the quote) | `src/fixture/onboarding.ts`, `authorities.ts` (`onboarding`) | fake; nothing is sent; the code opens the demo only and is read by its letters and digits, a dash or a space between its groups does not matter |
| The academy's side (sample owner and admin, what they shared, replied to, asked about or withdrew) | `src/fixture/academy-side.ts`; the demo's choices in the app's `localStorage` | fake; replies and photos carry no child; a named record request an academy shares moves the officials' request with it |
| Assistant questions | nowhere | a free question is matched and answered in memory; it is not stored and is sent to no service |
| Children | nowhere | the fixture holds counts only; no child's name, date of birth or record exists in this package |
| Reports as documents (`getReport`) and schedules of a report (recipient officials, cadence, format, editions, who scheduled) | `src/fixture/reports-docs.ts`, `reports.ts`; schedules in the app's `localStorage` | fake; every count of children is a `Count` / `Rate` suppressed by the server with the participation rules, safety is counts and times, adults only in the staff reports; no field can hold a child's name. A schedule is a write that replays on its key, sends nothing and is cleared by "Reset demo data" |
| Sessions, half-done sign-ins, passkeys, invitations, locks and the portal's session (device kind, browser and system as the server read them; a passkey's id and name; times) | `src/fixture/auth-data.ts` (`FixtureState.auth`); the app's `localStorage` once signed in the demo | fake; never an address, a cookie value, a public key or a real device; the sample codes and invitation tokens are public and fixed (`getDemoAuthSamples`); audit lines carry no code and no device; cleared by "Reset demo data" |
| Uploaded files, export files and the state of sends (file names, sizes, SHA-256, scan state, export jobs, deliveries with a masked address) | `src/fixture/files-data.ts`, `files.ts`, `exports.ts`, `deliveries.ts`; the object store's bytes in memory only | fake; a facility photo that marks a person is refused; an export is cut to reach and suppressed like the screen and a guard refuses a named child or an uncut small count; an address in a delivery is shown with its middle hidden; cleared by "Reset demo data" |
| Demo state (which sample official is signed in, which authority) | the app's `localStorage`, key `academorix.oversight.demo.v1` | fake ids only; cleared by "Reset demo data" |
