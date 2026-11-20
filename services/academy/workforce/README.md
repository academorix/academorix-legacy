# workforce (`services/academy/workforce`)

The duty rota and what hangs off it: shifts and who is on them, shift swaps and cover offers,
staff availability and leave with entitlement balances, and clock-in / clock-out with a place
check. Server only for now (no console or mobile screens), behind the `workforce` module flag
(on from day 1, owner rule of 20 Nov 2026: every feature ships enabled; an operator or an academy
can switch it off, and every endpoint then answers `failed_precondition` `workforce_module_off`). Design: `WORKFORCE-END-TO-END.md` sections 2 to 5 and 10,
`PRESENCE-AND-PROOF.md` section 3. In scope: the base rota (W1 / W2 minimum), W3 swaps and cover,
W4 availability and leave, W6 clocking from the phone and by a manager. Not in scope: planning
rules, station / badge and bound-phone proof (W5: `proof` on a clock event stays empty), payroll.

Service, database and client name: `workforce`. Tenant and caller always come from AuthData.

## Permissions

| Key                | Who                                         | Reach                                                                                        |
| ------------------ | ------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `workforce.view`   | owner, admin, branch manager                | read everything in the academy (rota, swaps, leave, balances, clock events)                  |
| `workforce.manage` | owner, admin, branch manager                | create / assign / cancel shifts, approve swaps and leave, set balances, manual clock entries |
| `workforce.self`   | every staff role (also owner / admin)       | own rota, availability, leave, swaps, clock; the staff id is the caller's, never a request field |

The check is `can(a, key, null)` ("held anywhere in the academy"). By default
(`workforce.rota.branchManagersSeeAll` on) a branch manager's `workforce.manage` reaches the whole
academy's rota. With that setting off, the shift, swap and clock endpoints narrow to the venues
inside the scope where the caller holds the permission (see AGENTS.md, "Known limits"); leave,
availability and balances are staff-level and are not narrowed.

## Endpoints

Every write takes an `Idempotency-Key` header and is authorised before `idempotent()`. Lists page
with `cursor` / `limit` (`@academorix/db` cursors, 1 to 100, default 50).

| Endpoint (file)                  | Method | Path                                    | Permission         | Notes |
| -------------------------------- | ------ | --------------------------------------- | ------------------ | ----- |
| `createShift` (api-shifts)       | POST   | `/workforce/shifts`                     | manage             | venue (a scheduling `venue` resource), role, start, end (at most 24 h), `offSite`, `remoteAllowed`, note |
| `listShifts` (api-shifts)        | GET    | `/workforce/shifts`                     | view               | `from`, `to`, `venueId`, `status`, cursor; each shift with its live assignments |
| `myShifts` (api-shifts)          | GET    | `/workforce/my-shifts`                  | self               | the caller's own live assignments |
| `assignShift` (api-shifts)       | POST   | `/workforce/shifts/:id/assign`          | manage             | one live assignment per shift: assigning someone else releases the previous person; refused for leave, availability or overlap |
| `cancelShift` (api-shifts)       | POST   | `/workforce/shifts/:id/cancel`          | manage             | its open swaps and cover offers are cancelled |
| `confirmAssignment` (api-shifts) | POST   | `/workforce/assignments/:id/confirm`    | self (own)         | someone else's assignment is `not_found` |
| swaps (api-swaps)                | POST   | `/workforce/swaps`                      | self               | W3: ask a swap (named taker, optional offered shift) or a cover offer (no taker) |
|                                  | GET    | `/workforce/swaps`                      | view / self        | all for view; self sees own and the open cover offers they could take |
|                                  | POST   | `/workforce/swaps/:id/accept`, `/decline` | self (the taker) | an open offer is accepted by any eligible staff member |
|                                  | POST   | `/workforce/swaps/:id/cancel`           | self (the asker)   |  |
|                                  | POST   | `/workforce/swaps/:id/approve`, `/reject` | manage           | approval reassigns in one transaction; with `workforce.swaps.needApproval` off an accept completes it |
| availability (api-leave)         | PUT    | `/workforce/availability`               | self               | replaces the caller's windows |
|                                  | GET    | `/workforce/availability`               | view / self        |  |
| leave (api-leave)                | POST   | `/workforce/leave`                      | self               | request; days, notice and balance checks |
|                                  | GET    | `/workforce/leave`                      | view / self        |  |
|                                  | POST   | `/workforce/leave/:id/approve`, `/decline` | manage          | approved leave blocks assignment and swaps onto those days |
|                                  | POST   | `/workforce/leave/:id/cancel`           | self               |  |
|                                  | PUT    | `/workforce/leave-balances/:staffId`    | manage             | sets the entitlement for a year and kind |
|                                  | GET    | `/workforce/leave-balances`             | view / self        | entitled, used (approved days, computed), remaining |
| clock (api-clock)                | POST   | `/workforce/clock`                      | self               | own phone: place check against the venue pin |
|                                  | POST   | `/workforce/clock/manual`               | manage             | a manager's entry, reason of 10 to 500 characters, audited |
|                                  | GET    | `/workforce/clock`                      | view / self        | `exceptions` filter (events with flags) |
| devices (api-devices)            | POST   | `/workforce/devices`                    | self               | W5: ask to bind this phone (label, platform, the PUBLIC half of its key); one open request per person |
|                                  | GET    | `/workforce/devices`                    | view / self        | phones with fingerprint and status (never the key); `canDecide` / `canRevoke` come from the server |
|                                  | POST   | `/workforce/devices/:id/approve`, `/reject` | manage         | approval makes it the person's one active phone and the earlier one `replaced`; never one's own unless the only manager |
|                                  | POST   | `/workforce/devices/:id/revoke`         | manage / self (own) | lost phone or leaver; someone else's phone is `not_found` for a person |

## Files

| File                                 | What it is |
| ------------------------------------ | ---------- |
| `encore.service.ts`, `db.ts`, `orm.ts`, `cache.ts`, `support-recorder.ts`, `audit-publish.ts` | the service wiring, as every tenant-data service |
| `entities.ts`, `migrations/1_workforce.up.sql` | seven tenant-owned tables, RLS ENABLE + FORCE, indexes on (tenant), (tenant, staff), (tenant, shift), (tenant, starts_at) |
| `authz.ts`                           | `selfCaller`, `viewerCaller`, `managerCaller`, `readerCaller`, `venueReach` / `loadVenueReach` / `assertVenueReach`, `assertModuleOn`, ids and paging; signatures in its header comment |
| `rules.ts`, `rules-eligibility.ts`   | pure rules: overlap, haversine, minute windows, date counting, availability semantics |
| `rules-reach.ts`, `rules-clock.ts` | pure venue reach (`workforce.rota.branchManagersSeeAll`) and the clock rules |
| `eligibility.ts`                     | `assertCanWork`: leave, availability and overlap for assigning or approving a swap |
| `venues.ts`                          | the academy's venues, pins and time zone, read from scheduling's internal `occupancy` |
| `wire.ts`                            | wire types and entity mappers for every area |
| `settings-definitions.ts`, `settings-read.ts` | the seven `workforce.*` settings and their bounded reader |
| `erasure.ts`, `member-erasure.ts`    | tenant erasure; account erasure (see AGENTS.md) |
| `field-classes.ts`                   | the data class of every field |

## Venue pin for the clock

A venue is a scheduling resource of kind `venue`; its pin is the resource's `location`
(`venues.ts` `venuePin(venueId)`, one internal `scheduling.occupancy` call with the caller's
AuthData). No facilities change is needed. When the venue has no pin the clock records
`at_venue = null` with the flag `no_venue_pin` and does not refuse. The facilities venue model's
own `plot.pin` is not read.

## Settings

| Key                                   | Default | Bounds    | Meaning |
| ------------------------------------- | ------- | --------- | ------- |
| `workforce.swaps.needApproval`        | true    |           | an accepted swap waits for a manager |
| `workforce.clock.graceMinutes`        | 15      | 0 to 120  | later than this after the start: flag `late` |
| `workforce.clock.earlyMinutes`        | 30      | 0 to 240  | earlier than this before the start: flag `early` |
| `workforce.clock.placeRadiusMeters`   | 150     | 50 to 1000 | within this distance counts as at the venue |
| `workforce.leave.noticeDays`          | 0       | 0 to 60   | whole days of notice a leave request needs |
| `workforce.clock.missingLocation`     | `flag`  | `flag`, `refuse` | a phone clock-in with no location reading: record it with `weak_location`, or refuse it (`workforce_location_required`); an academy may only pick the stricter `refuse` |
| `workforce.rota.branchManagersSeeAll` | true    |           | true: managers and viewers reach the whole academy's rota; false: only the venues inside their scope (lockable by Ops) |

Scopes: platform and academy; written with `workforce.manage`. Read with `workforceSettings(tenantId)`.
