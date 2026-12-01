# frontdesk — agent notes

- Never write another module's data. Check-in and pickup are safety's calls (`advanceSession`, `verifyPickup`);
  money is a commerce order; a decision is the owner's API under the caller's AuthData.
- The desk records Arrived / Checked in only — never start or end a session.
- Read-only academy: `deskCheckIn`, `deskVerifyPickup`, `stationLookup`, `stationCheckIn` and the
  visitor log (`checkInVisitor`, `checkOutVisitor`, `assignVisitorEscort`: who is on site with the
  children) carry `tags: ["safety-always"]` (`lib/read-only.ts` SAFETY_ALWAYS, owner rule: check-in
  and pickup are never locked by a plan or by billing), and so do safety's `advanceSession` /
  `verifyPickup` they call (an internal call to an exposed endpoint runs its guard too). Day
  passes, the till and approvals stay refused. Suspended refuses them all. A write-scoped academy
  API key and a support session acting as a member get the same reach as that person while
  read-only.
- Visitor and day-pass names are display names only; audit payloads carry the badge and
  purpose, never the name. The retention cron is the only thing that edits a signed-out entry.
- `desk_tenants` is the one global table (tenant public ids for the cron). Keep it id-only.
- The reception screen's read (L-C1, ACA-1452, `reception-screen.ts`, `GET /front-desk/reception-screen`):
  behind `frontDesk.receptionScreen` (off everywhere) and the module gate; desk roles and head coaches.
  A lobby screen is seen by anyone, so nothing on it names a person (`receptionScreenSessions`,
  `receptionNotices` in the domain; competition's `receptionScores`). The screen itself waits for its
  board (design first).
- Interim approval requests (playing-up, discount, leave) move to their modules when those
  ship a request API; the inbox row shape doesn't change.

## Generated files

- The service is declared in `service.declaration.ts` (literals only; the generator reads it, never runs it).
  `pnpm academorix gen service desk/front-desk` writes `encore.service.ts`, `db.ts`, `orm.ts`, `cache.ts`,
  `audit-publish.ts`, `support-recorder.ts`, `erasure.ts`, `cron.ts` and `api.ts`; `--check` exits 1
  when one is stale, missing or edited by hand. **Never edit those nine files**: change the declaration and run the command.
- Generated endpoints: the six reads `dayPassVenues`, `dayPasses`, `tillState`, `tillDay`, `tillReceipt` and `approvals`
  (the role check, and the date, id or settings step that needs the caller or another service, run first as `prepare`,
  then one transaction) and the write `openTill` (tag `financial`; permission, float check, key and replay, the tenancy
  read as `before` inside the replay, one transaction, `till.opened`). Their handlers are plain functions in `passes.ts`,
  `till.ts` and `approvals.ts`, their wire types in `wire.ts`. The order in each wrapper is fixed by the declaration and
  pinned by `order.test.ts`.
- Everything else is written by hand and listed under `handWritten`: the visitor log, the check-in station and the desk
  check-in (child-safety tags: `services/platform/service-kit/__tests__/read-only.test.ts` pins the file of each, so they stay in `visitors.ts`,
  `station.ts`, `reception.ts`), the writes that call another service between or inside transactions (`sellDayPass`,
  `takeTillPayment`, `raiseApprovalRequest`, `decideApprovals`), the till writes with a dynamic audit action or a second
  transaction, and the internal endpoints.
- `stationLookups` (the station's rate-limit keyspace, `station-cache.ts`) and `recordSystemAudit` (the cron's audit
  line, whose request id comes from the call's trace, `system-audit.ts`) are not in the generated shape: they live in
  their own hand-written files. The visitor-retention cron is generated (its endpoint `redactVisitorsDaily` is in
  `visitors.ts`); the six subscriptions are NOT: they are written by hand at the foot of `approvals.ts`
  (`onRefundChanged` ...) and in `settings-read.ts` (`onSettingsChanged`), because a subscription in a generated file
  is not registered in an `encore test` process (the tests of the inbox wait for the delivery).
- Tenant erasure reports the word `front-desk` (not `frontdesk`) to tenancy: `erasure.name` in the declaration keeps it.

## PII

| Data                                              | Table                                                                                                                        | Class    | Notes                                                                                                         |
| ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------- |
| Visitor display name, company                     | `visitors`                                                                                                                   | pii      | redacted 30 days after sign-out (cron); never in audit payloads                                               |
| Host / escort / desk user names                   | `visitors`                                                                                                                   | pii      | staff names                                                                                                   |
| Day-pass holder name                              | `day_passes`                                                                                                                 | pii      | display name only (digits refused)                                                                            |
| Athlete / requester names in the inbox            | `approvals.title`, `.athlete`                                                                                                | pii      | copied from owners' events; shown to `approvals.view` holders                                                 |
| Walk-in candidates (names, email, phone digits)   | — (people, per request)                                                                                                      | pii      | read from people per lookup, never stored                                                                     |
| Open invoice amounts + due dates per payer        | `desk_invoices`                                                                                                              | internal | from `invoice-changed`; a balance and the day's due totals only                                               |
| Shared-desk device list (row 4.40)                | settings `frontDesk.sharedDesk.devices`                                                                                      | internal | random install id + the device's name (may name a person: "Sara's iPad"); never a hardware id                 |
| Desk default branch (spec 057 V.28)               | settings `frontDesk.defaultBranch` (user, per academy)                                                                       | internal | a scope id; the member only; the board's `branchScopeId` is a filter inside the grants, never an access check |
| Desk last-use time (idle sign-out, spec 057 V.28) | device only: mobile SecureStore `academorix.sharedDesk.lastActivity`, console localStorage `academorix.console.lastActivity` | internal | a timestamp, never what was touched; the mobile one is deleted on sign-out                                    |
