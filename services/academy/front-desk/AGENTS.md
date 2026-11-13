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
- Interim approval requests (playing-up, discount, leave) move to their modules when those
  ship a request API; the inbox row shape doesn't change.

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
