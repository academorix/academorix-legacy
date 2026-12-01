# frontdesk (`services/academorix/academy/reception`)

The front desk (M9): the reception board, desk check-in, walk-in lookup, the visitor log,
day passes and the approvals inbox. Rules come from `@academorix/domain` (`front-desk/`:
`arrivalState`, `sessionPhase`, `walkInLookup`, `validateVisitorDraft`, `nextBadge`,
`redactVisitor`, `checkDayPassSale`, `sortApprovals`, `checkApprovalDecision`); this service
maps them onto rows and onto the owning services. It owns no one else's data.

| Endpoint               | Method | Path                                        | Permission                                       | Notes                                                           |
| ---------------------- | ------ | ------------------------------------------- | ------------------------------------------------ | --------------------------------------------------------------- |
| `receptionBoard`       | GET    | `/front-desk/board`                         | `reception.use`, or head coach (own teams)       | sessions from scheduling `sessionsBetween`; `?branchScopeId=` (the member's `frontDesk.defaultBranch`) narrows them to one branch inside the grants, an unknown id is no filter |
| `frontDeskToday`       | GET    | `/front-desk/today`                         | as the board                                     | board totals + open invoices due today / overdue (`orders.manage`) |
| `deskCheckIn`          | POST   | `/front-desk/check-in`                      | `reception.checkin` / head coach on the team     | Arrived / Checked in only; safety `advanceSession`              |
| `deskVerifyPickup`     | POST   | `/front-desk/pickup`                        | as check-in                                      | relayed to safety `verifyPickup`                                |
| `walkInLookupEndpoint` | GET    | `/front-desk/walk-in?q=`                    | `reception.use`                                  | candidates from people `walkInCandidates`; balances from events |
| `visitorLog`           | GET    | `/front-desk/visitors`                      | `reception.use` or `visitors.manage`             | on site / today / recent (inside retention)                     |
| `checkInVisitor`       | POST   | `/front-desk/visitors`                      | `visitors.manage`                                | display name only; next free badge                              |
| `checkOutVisitor`      | PUT    | `/front-desk/visitors/:visitorId/check-out` | `visitors.manage`                                | once                                                            |
| `assignVisitorEscort`  | PUT    | `/front-desk/visitors/:visitorId/escort`    | `visitors.manage`                                | escort = an academy member (identity `contacts`)                |
| `saveDayPassVenue`     | POST   | `/front-desk/day-pass-venues`               | `visitors.manage` on the branch                  | daily capacity + price (minor units)                            |
| `dayPassVenues`        | GET    | `/front-desk/day-pass-venues`               | `reception.use` or `visitors.manage`             | sold / remaining for a date                                     |
| `dayPasses`            | GET    | `/front-desk/day-passes`                    | `reception.use` or `visitors.manage`             |                                                                 |
| `sellDayPass`          | POST   | `/front-desk/day-passes`                    | `visitors.manage` (+ commerce's `orders.manage`) | ONE commerce order; advisory lock on the venue-day              |
| `redeemDayPass`        | PUT    | `/front-desk/day-passes/:passId/redeem`     | `reception.use` or `visitors.manage`             | once, on its day                                                |
| `approvals`            | GET    | `/front-desk/approvals`                     | `approvals.view`, or head coach (clashes only)   | kinds the caller can't read are listed in `hiddenKinds`         |
| `raiseApprovalRequest` | POST   | `/front-desk/approvals/requests`            | any staff role                                   | interim: playing-up, discount, leave; coach clash (D3)          |
| `decideApprovals`      | POST   | `/front-desk/approvals/decide`              | as `approvals` + the owner's permission          | calls commerce / people / scheduling; one failure never blocks the others |
| `redactVisitorsDaily`  | POST   | `/internal/front-desk/visitors/redact`      | internal                                         | cron `frontdesk-visitor-retention`, 02:30 daily                 |

Every write takes an `Idempotency-Key` (24 h, per tenant, in the cache) and publishes
`audit-recorded` (visitor._, day_pass._, approval_request.decided). Desk check-in and pickup
are audited by safety.

**Approvals inbox** is a read model: `refund-changed` (commerce), `transfer-changed` and
`document-changed` (people) fill it; playing-up, discount and leave requests are raised here
until their modules have a request API. A decision calls the owning service under the
caller's own AuthData (`commerce.decideRefunds`, `people.decideTransfer`,
`people.verifyDocument` / `rejectDocument`, `people.enrollAthlete` with `ageOverride`).

**Coach clash across branches (blueprint D3).** Scheduling refuses a session whose coach is
already booked (`coach_double_booked`, first write wins). When the earlier session is in another
branch, the blocked side raises `schedule_conflict` with that session's id, its own team's
`scopePath` and a resolution (`move` + new `start` / `end`, or `cancel`). The session is read
from scheduling (`sessionInfo`); the row lives at that session's path and is shown to staff
reaching either branch. The other branch sees only the title (the slot's time) and the
proposed change, never the reason or the requester (`scheduleConflictView`). Its head coaches
and branch managers get a kind-only staff push (`approval_requested`); one of them, or a
manager with `events.manage` there, decides. Approving calls `scheduling.moveSession` /
`cancelSession` under the decider's own AuthData (scheduling re-checks rights and conflicts);
declining keeps the earlier session. Audited as `approval_request.decided`.

**Events.** Publishes none. Subscribes to `refund-changed`, `invoice-changed` (open
invoices per payer for the lookup), `transfer-changed`, `document-changed`.

**Safety** owns the session timeline and pickup: the board reads `sessionSafety` per session
(stages, pickup list names + relationship, medical flag), check-in calls `advanceSession`,
pickup calls `verifyPickup`. When safety refuses (a `reception.use`-only caller) the board
falls back to the desk's own record (`desk_arrivals`).

Tests: `front-desk.test.ts` (reception, walk-in via people, visitors + retention, day passes
via commerce, approvals, isolation), `migrations.test.ts`.

## Generated files

`service.declaration.ts` declares the service (name, middlewares, database, idempotency, audit, erasure, the
retention cron and the seven generated endpoints). `pnpm academorix gen service academorix/academy/reception`
turns it into `encore.service.ts`, `db.ts`, `orm.ts`, `cache.ts`, `audit-publish.ts`, `support-recorder.ts`, `erasure.ts`,
`cron.ts` and `api.ts`; add `--check` to verify them (exit 1 if one is stale, missing or edited by hand).
These nine files are generated: edit the declaration, never them. The six subscriptions are written by hand at the
foot of `approvals.ts` and `settings-read.ts` (a subscription in a generated file is not registered in an `encore test`
process, so its messages are never delivered there). The generated endpoints are `dayPassVenues`, `dayPasses`,
`tillState`, `openTill`, `tillDay`, `tillReceipt` and `approvals` (handlers in `passes.ts`, `till.ts`, `approvals.ts`); the
other endpoints are written by hand in their files. `order.test.ts` pins the order of the generated ones.
