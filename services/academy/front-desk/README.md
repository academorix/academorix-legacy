# frontdesk (`services/academy/front-desk`)

The front desk (M9): the reception board, desk check-in, walk-in lookup, the visitor log,
day passes and the approvals inbox. Rules come from `@academorix/domain` (`front-desk/`:
`arrivalState`, `sessionPhase`, `walkInLookup`, `validateVisitorDraft`, `nextBadge`,
`redactVisitor`, `checkDayPassSale`, `sortApprovals`, `checkApprovalDecision`); this service
maps them onto rows and onto the owning services. It owns no one else's data.

| Endpoint               | Method | Path                                        | Permission                                       | Notes                                                           |
| ---------------------- | ------ | ------------------------------------------- | ------------------------------------------------ | --------------------------------------------------------------- |
| `receptionBoard`       | GET    | `/front-desk/board`                         | `reception.use`, or head coach (own teams)       | sessions from scheduling `sessionsBetween`                      |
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
| `approvals`            | GET    | `/front-desk/approvals`                     | `approvals.view`                                 | kinds the caller can't read are listed in `hiddenKinds`         |
| `raiseApprovalRequest` | POST   | `/front-desk/approvals/requests`            | any staff role                                   | interim: playing-up, discount, leave                            |
| `decideApprovals`      | POST   | `/front-desk/approvals/decide`              | `approvals.view` + the owner's permission        | calls commerce / people; one failure never blocks the others    |
| `redactVisitorsDaily`  | POST   | `/internal/front-desk/visitors/redact`      | internal                                         | cron `frontdesk-visitor-retention`, 02:30 daily                 |

Every write takes an `Idempotency-Key` (24 h, per tenant, in the cache) and publishes
`audit-recorded` (visitor._, day_pass._, approval_request.decided). Desk check-in and pickup
are audited by safety.

**Approvals inbox** is a read model: `refund-changed` (commerce), `transfer-changed` and
`document-changed` (people) fill it; playing-up, discount and leave requests are raised here
until their modules have a request API. A decision calls the owning service under the
caller's own AuthData (`commerce.decideRefunds`, `people.decideTransfer`,
`people.verifyDocument` / `rejectDocument`, `people.enrollAthlete` with `ageOverride`).

**Events.** Publishes none. Subscribes to `refund-changed`, `invoice-changed` (open
invoices per payer for the lookup), `transfer-changed`, `document-changed`.

**Safety** owns the session timeline and pickup: the board reads `sessionSafety` per session
(stages, pickup list names + relationship, medical flag), check-in calls `advanceSession`,
pickup calls `verifyPickup`. When safety refuses (a `reception.use`-only caller) the board
falls back to the desk's own record (`desk_arrivals`).

Tests: `front-desk.test.ts` (reception, walk-in via people, visitors + retention, day passes
via commerce, approvals, isolation), `migrations.test.ts`.
