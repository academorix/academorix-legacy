# workforce (`services/workforce/workforce`)

The duty rota and what hangs off it: shifts and who is on them, shift swaps and cover offers,
staff availability and leave with entitlement balances, clock-in / clock-out with a place
check, and the staff status word (ACA-1837, below; server only, no console or mobile screens yet).
Behind the `workforce` module flag (on in every environment since the CTO's ruling of 2 Dec 2026,
FIG-88; off for the pilot before: an operator can still turn it off for one academy, and every
endpoint then answers `failed_precondition` `workforce_module_off`). The
console's Workforce pages (`/workforce`: overview with hours to pay, duty rota, tasks today, opening
and closing, task templates) sit under People on the rail, listed only while the module is on for
the academy and the person holds `workforce.view` or `workforce.manage` (`workforce.self` alone
reaches the staff app, never the console pages); the server still answers every read. Design: `WORKFORCE-END-TO-END.md` sections 2 to 5 and 10,
`PRESENCE-AND-PROOF.md` section 3. In scope: the base rota (W1), W2 planning (templates, the plan
check, open shifts, publish), W3 swaps and cover, W4 availability and leave, W6 clocking from the
phone and by a manager. Not in scope: station / badge and bound-phone proof (W5: `proof` on a clock
event stays empty), payroll.

Service, database and client name: `workforce`. Tenant and caller always come from AuthData.

## Permissions

| Key                | Who                                         | Reach                                                                                        |
| ------------------ | ------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `workforce.view`   | owner, admin, branch manager                | read everything in the academy (rota, swaps, leave, balances, clock events)                  |
| `workforce.manage` | owner, admin, branch manager                | create / assign / cancel shifts, approve swaps and leave, set balances, manual clock entries |
| `workforce.self`   | every staff role (also owner / admin)       | own rota, availability, leave, swaps, clock, status; the staff id is the caller's, never a request field |
| `workforce.status.view` | staff roles, the front desk, guardians, adult athletes | who is reachable: a staff member's status WORD only (see Staff status); a family member is narrowed by the server to the coaches of their own children's teams |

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
| clock (api-clock)                | POST   | `/workforce/clock`                      | self               | own phone: place check against the venue pin; `proofId` spends a presence proof (required with `workforce.clock.presenceProof` = `require`) |
|                                  | POST   | `/workforce/clock/manual`               | manage             | a manager's entry, reason of 10 to 500 characters, audited |
|                                  | GET    | `/workforce/clock`                      | view / self        | `exceptions` filter (events with flags) |
| insight board (api-insight-board) | GET   | `/workforce/insight/today`              | view / manage      | W13: who is in by venue, who is late, shifts nobody holds, first aider and safeguarding lead on site (first aiders in as ids), minutes worked so far against the day's plan; `date?` |
|                                  | GET    | `/workforce/insight/period`             | view / manage      | W13: hours clocked against planned, punctuality, swaps asked and filled, empty shifts, credentials about to lapse; `from`, `to` (92 days at most) |
| `readTimesheet` (api-timesheet)  | GET    | `/workforce/timesheet`                  | view / self        | `from`, `to` (local dates, at most 62 days), `staffId`; paired from the clock, never stored; venue reach as the clock log |
| `timesheets` (api-timesheet)     | POST   | `/internal/workforce/timesheets`        | internal           | the contract's hours read for money/finance payroll (finance authorises its reader) |
| `onDuty` (api-timesheet)         | POST   | `/internal/workforce/on-duty`           | internal           | the contract's rota + clock read: on a shift now (with margins), clocked in |
| `createTask` (api-tasks)         | POST   | `/workforce/tasks`                      | manage             | on a shift (due on its start date; for whoever is on it unless a person is named) and / or for a person (`dueOn` today or later); title 1 to 120 characters; at most 50 live tasks a shift |
| `listTasks` (api-tasks)          | GET    | `/workforce/tasks`                      | view / self        | `mine`, `shiftId`, `staffId`, `from`, `to` (due dates), `state`, cursor; self sees its own (named, or on a shift it is on); shift tasks narrowed by venue reach |
| `updateTask` (api-tasks)         | PATCH  | `/workforce/tasks/:id`                  | manage             | an open task's title or person |
| `completeTask` / `reopenTask` (api-tasks) | POST | `/workforce/tasks/:id/done`, `/reopen` | self (its person) or manage | tick / untick; someone else's task is `not_found` |
| `cancelTask` (api-tasks)         | POST   | `/workforce/tasks/:id/cancel`           | manage             | withdraw an open task; cancelling a shift cancels its open tasks |
| task templates (api-task-templates) | POST | `/workforce/task-templates`           | manage             | ACA-937: a named list of 1 to 30 task lines; kind `tasks`, `opening` or `closing` (a checklist names its venue) |
|                                  | GET    | `/workforce/task-templates`             | view               | `kind`, `venueId`, `archived`, cursor; a venue's template by venue reach |
|                                  | PATCH  | `/workforce/task-templates/:id`         | manage             | name, lines and / or venue; tasks already applied keep their words |
|                                  | POST   | `/workforce/task-templates/:id/archive` | manage             | its tasks stay |
|                                  | POST   | `/workforce/task-templates/:id/apply`   | manage             | one duty task per line on a live, future shift of the template's venue, for whoever is on it; once per shift while live |
| `listChecklists` (api-checklists) | GET   | `/workforce/checklists`                 | view / self        | `on` (local date, default today), `venueId`, `kind`; each checklist with its lines, `total`, `done`, `complete`; self sees the shifts it is on |
| `workforceInsight` (api-insight) | GET    | `/workforce/insight`                    | view               | `from`, `to` (at most 62 days): shifts, tasks, checklists, hours, waiting leave and swaps; counts and minutes only |
| `hoursToPay` (api-insight)       | GET    | `/workforce/hours-to-pay`               | view               | `from`, `to`: worked, planned, overtime and outside-shift minutes per person, open entries, `ready`; HOURS ONLY, pay stays in money/finance |
| templates (api-plan)             | POST   | `/workforce/templates`                  | manage             | W2: a named weekly pattern for one venue with its slots (weekday, local minutes, role, head count) |
|                                  | GET    | `/workforce/templates`                  | view               | `venueId`, `includeArchived` |
|                                  | PUT    | `/workforce/templates/:id`              | manage             | name / note and / or replace the slots |
|                                  | POST   | `/workforce/templates/:id/archive`      | manage             | shifts already made stay |
|                                  | POST   | `/workforce/templates/:id/apply`        | manage             | DRAFT shifts for a period (at most 92 days); `dryRun` previews; a re-apply adds nothing |
| `planCheck` (api-plan)           | GET    | `/workforce/plan/check`                 | view               | the period's findings, each `block` or `warn`, the rule modes, `publish: ready \| needs_override \| blocked` and the kinds an override would cover |
| `listOpenShifts` (api-plan)      | GET    | `/workforce/open-shifts`                | view / self        | shifts nobody holds; self sees the published ones it could take |
| `publishRota` (api-plan)         | POST   | `/workforce/shifts/publish`             | manage             | publishes the period's drafts and tells the people on them; a block refuses it, warnings need `force` + a reason (audited) |
| devices (api-devices)            | POST   | `/workforce/devices`                    | self               | W5: ask to bind this phone (label, platform, the PUBLIC half of its key); one open request per person |
|                                  | GET    | `/workforce/devices`                    | view / self        | phones with fingerprint and status (never the key); `canDecide` / `canRevoke` come from the server |
|                                  | POST   | `/workforce/devices/:id/approve`, `/reject` | manage         | approval makes it the person's one active phone and the earlier one `replaced`; never one's own unless the only manager |
|                                  | POST   | `/workforce/devices/:id/revoke`         | manage / self (own) | lost phone or leaver; someone else's phone is `not_found` for a person |
| presence (api-presence)          | POST   | `/workforce/presence/challenge`         | self               | ACA-1975: a 60-second one-time challenge for the caller's active phone (purpose `clock_in` / `clock_out` / `inspection_visit`, subject?) with the exact text to sign; at most five open |
|                                  | POST   | `/workforce/presence/proof`             | self               | the phone's signature over that text: a yes / no proof with the device id and the server's time; the signature is never kept; a challenge is answered once |
|                                  | POST   | `/workforce/presence/manual`            | manage             | a manager's entry for someone else's inspection visit (reason 10 to 500 characters, audited); never a yes, never one's own |
| `usePresenceProof` (api-presence) | POST  | `/internal/workforce/presence/use`      | internal           | the contract's spend: the caller's own proof for a purpose and subject, once, inside five minutes; `ref` names what spent it (the inspection handshake's confirm step, which asks with no subject) |
| handover (api-handover)          | GET    | `/workforce/handover-draft`             | self               | ACA-1507 (flag `workforce.handover`): the caller's shift to hand over now (or `shiftId`) and the venue's next people, the first suggested |
|                                  | POST   | `/workforce/handovers`                  | self               | the four checks and a note (1,000 characters, never a child's health); one per person per shift; from 30 min before the start to 12 h after the end |
|                                  | GET    | `/workforce/handovers`                  | self / view        | `box` inbox (to me, and the venue's handovers to the next shift I take over) / sent (by me) / all (view, in venue reach); `from`, `to`, cursor; never one past its 90 days |
|                                  | POST   | `/workforce/handovers/:id/read`         | self (recipient)   | marks it read once (for one to the next shift: the first person who takes over); anyone else `not_found` |

| status (api-status)              | GET    | `/workforce/status/mine`                | self               | my word (while live), my automatic choice and what is shown for me |
|                                  | PUT    | `/workforce/status/mine`                | self               | set my word: `word`, optional `until` |
|                                  | POST   | `/workforce/status/mine/clear`          | self               | clear my word now |
|                                  | PUT    | `/workforce/status/mine/auto`           | self               | choose a status worked out from the schedule and the clock-in (default off) |
|                                  | GET    | `/workforce/status`                     | view               | every staff member's shown status with its source and clearing time |
|                                  | GET    | `/workforce/status/reachable`           | status.view        | who is reachable: person and WORD only |

The insight board (W13, ACA-1358) is read only, ids, counts and whole minutes. Its pure rules are in
`rules-insight-board.ts`; the cover facts come from safety's internal `staffCover` (by user id: a valid
first-aid credential, a place on the safeguarding lead rota, credentials expiring or expired: words,
booleans and dates only). When safety does not answer the board still comes with `coverChecked: false`
and the cover answers null. A branch manager's venue reach applies; the console's Staff today widget
reads `/insight/today` and resolves names only from the staff list the viewer may already read.

## Staff status (ACA-1837)

A coach or staff member shows one of four words: `on_the_pitch`, `in_a_session`, `off_today`,
`at_a_tournament` (a closed list in `@academorix/domain` `staff-status.ts`; a client turns each into
its own wording, so no sport and no place is named). Families and the front desk see WHO is
reachable as the word only: `/workforce/status/reachable` answers `{ staffId, word }` and nothing
else (no source, no time, no venue, no session, no shift, no coordinate, no leave kind or reason).

- **Clears itself.** Every word is stored with the instant it clears (`clears_at`, always set): a
  session word at the end of the session it follows (the one running now, or one that starts within
  the hour; with neither the person says `until`, within 12 hours), `off_today` at the end of the
  academy's local day, a tournament at the `until` given (a week at most) or the end of the day. Every
  read ignores a word past that instant, and a cron (`status-sweep.ts`, every ten minutes,
  `workforce_status_expired_tenants` then one academy at a time under its own RLS) removes it. Pure
  rules: `rules-status.ts`.
- **From the schedule and the clock-in (optional, the person's own choice, default off).** A running
  session the person coaches is `in_a_session`; a clock-in at the venue for a training or a match
  turns it into `on_the_pitch`; approved leave today is `off_today` (the word only). Worked out on
  each read from scheduling's internal `staffSessionWindows` (times and a kind, never a team or a
  venue), the clock events and the leave; nothing worked out is stored. A word the person set wins
  while it is live. Scheduling not answering means no automatic words, never a guess.
- **Who reads what.** `workforce.view` holders: the list with source and clearing time. Everyone with
  `workforce.status.view`: `reachable`. Staff and the front desk (anyone with `workforce.self`,
  `workforce.view` or `workforce.manage`) see every staff member with a status; a family member
  (guardian, adult athlete) only the coaches of their own children's / own teams, which scheduling's
  internal `familyCoaches` works out from the CALLER's person links (the server decides it; the
  request has no staff or family field). A person who no longer holds a staff role is not shown
  (`iam.activeStaff`).
- **Gates.** Every endpoint needs the `workforce` module AND the `workforce.staffStatus` capability
  (`authz.ts` `assertStatusOn`, refusal `workforce_status_off`, a failed flag read counts as off). The
  flag is off in every environment and is not in any all-on list; an operator turns it on for one
  academy from the operator console's flag list (a tenant override). The screens (console, mobile,
  family views) wait for a board.
- **Data.** `workforce_staff_status` (migration 9, one row per staff member and academy, RLS ENABLE +
  FORCE): the word, when it was set and when it clears, and the automatic choice. Deleted on account
  erasure. Audit: `workforce_status.set | cleared | auto_changed`, ids and words only.

## Files

| File                                 | What it is |
| ------------------------------------ | ---------- |
| `encore.service.ts`, `db.ts`, `orm.ts`, `cache.ts`, `support-recorder.ts`, `audit-publish.ts` | the service wiring, as every tenant-data service |
| `entities.ts`, `migrations/1_workforce.up.sql` | seven tenant-owned tables, RLS ENABLE + FORCE, indexes on (tenant), (tenant, staff), (tenant, shift), (tenant, starts_at) |
| `migrations/9_workforce_status.up.sql` | the staff status table (RLS ENABLE + FORCE), the sweep's tenant lookup and the extended erasure lookup |
| `api-status.ts`, `rules-status.ts`, `status-sweep.ts` | staff status: the endpoints, the pure clearing and automatic-status rules, the cron that removes a word past its end |
| `authz.ts`                           | `selfCaller`, `viewerCaller`, `managerCaller`, `readerCaller`, `venueReach` / `loadVenueReach` / `assertVenueReach`, `assertModuleOn`, ids and paging; signatures in its header comment |
| `rules.ts`, `rules-eligibility.ts`   | pure rules: overlap, haversine, minute windows, date counting, availability semantics |
| `rules-reach.ts`, `rules-clock.ts` | pure venue reach (`workforce.rota.branchManagersSeeAll`) and the clock rules |
| `rules-timesheet.ts`, `api-timesheet.ts` | timesheets paired from the clock and the on-duty read; the contract's provider side |
| `rules-tasks.ts`, `api-tasks.ts`, `migrations/2_workforce_tasks.up.sql` | duty tasks (`workforce_tasks`): title, due date, open / done / cancelled, whose a task is |
| `rules-task-templates.ts`, `api-task-templates.ts`, `api-checklists.ts`, `migrations/5_workforce_task_templates.up.sql` | ACA-937: task templates (`workforce_task_templates`) and the opening / closing checklists grouped from their lines |
| `rules-insight.ts`, `api-insight.ts` | ACA-937: the insight numbers and hours to pay, read from the timesheets (minutes only) |
| `rules-plan.ts`, `rules-templates.ts`, `api-plan.ts`, `migrations/3_workforce_plan.up.sql` | W2 planning: templates and their slots (`workforce_shift_templates`, `workforce_shift_template_slots`), the publish marks on shifts, the planning rules and the publish gate |
| `events.ts`, `rota-notify.ts`        | `workforce-rota-published` (ids and counts only) for a publish and for a change to a published shift |
| `eligibility.ts`                     | `assertCanWork`: leave, availability and overlap for assigning or approving a swap |
| `venues.ts`                          | the academy's venues, pins and time zone, read from scheduling's internal `occupancy` |
| `wire.ts`                            | wire types and entity mappers for every area |
| `api-insight-board.ts`, `rules-insight-board.ts` | the W13 insight board (today, period): the reads and their pure rules |
| `settings-definitions.ts`, `settings-read.ts` | the thirteen `workforce.*` settings and their bounded reader |
| `erasure.ts`, `member-erasure.ts`    | tenant erasure; account erasure (see AGENTS.md) |
| `field-classes.ts`                   | the data class of every field |
| `api-handover.ts`, `rules-handover.ts`, `handover-retention.ts`, `migrations/7_handovers.up.sql`, `migrations/8_handover_to_next_shift.up.sql` | ACA-1507 shift handover: endpoints, pure rules (note cleaning, the health word list, the window, the next people), the daily 90-day purge, the table |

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
| `workforce.rota.minRestHours`         | 10      | 0 to 24   | the least rest between one person's two shifts; an academy may only raise it |
| `workforce.rota.maxWeeklyHours`       | 48      | 1 to 84   | the most hours one person is planned in a local week (a warning); an academy may only lower it |
| `workforce.rota.credentialRule`       | `block` | `block`, `warn` | a person on a shift whose credential safety won't clear |
| `workforce.rota.safeguardingLeadRule` | `block` | `block`, `warn` | a venue-day with shifts and nobody as `safeguarding_lead` |
| `workforce.rota.firstAiderRule`       | `warn`  | `block`, `warn` | a venue-day with shifts and nobody as `first_aider` |
| `workforce.rota.restRule`             | `warn`  | `block`, `warn` | less rest than `minRestHours` |

The four `*Rule` settings are the CTO ruling of 26 Nov (ACA-1340): `block` refuses the publish and no
reason overrides it; `warn` lets a manager publish with a reason of 10 to 500 characters, recorded on
the `workforce_rota.published` audit event with the kinds it overrode. An academy may only pick the
stricter `block`. The other findings (an overlap, the weekly hours, leave, availability) always warn.
Credentials safety could not be asked about refuse the publish while the credential rule blocks.

Scopes: platform and academy; written with `workforce.manage`. Read with `workforceSettings(tenantId)`.

## The contract (`services/platform/service-kit/contracts/workforce.ts`)

The typed interface other services build to (CTO ruling 26 Nov, ACA-1339): rota, clock, timesheet and
tasks. Workforce is the only store; a reader never keeps a copy.

| Area      | Call                                      | Reader                                           |
| --------- | ----------------------------------------- | ------------------------------------------------ |
| rota      | `workforce.onDuty` (`duties`, `onDuty`)   | care/safety (on-duty coach window), the inspection handshake |
| clock     | `workforce.onDuty` (`clockedIn`)          | the same readers                                 |
| timesheet | `workforce.timesheets`                    | money/finance payroll: hours only, pay stays in finance |
| tasks     | `WorkforceTaskWire` (shape, version 1)    | served by `/workforce/tasks` (`api-tasks.ts`); the console and the staff app read it |

A timesheet entry pairs an `in` with the next `out` (local date of the in, academy time zone, whole
minutes). A second `in` closes the first as `missing_out`; an `out` with nothing open is `missing_in`;
an unclosed `in` is `in_progress` until its shift ends plus two hours (16 hours with no shift); an
assigned shift that ended with no event is `no_clock`. Flags carry the clock's own words (`late`,
`early`, `offline`, `off_site`, `remote`, `no_shift`), `manual` for a manager's entry, `not_at_venue`
for a phone event away from the venue and `overtime` beyond the shift's length. No coordinate,
distance, note or reason reaches a timesheet. Both internal calls answer `moduleOn: false` and
nothing else while the module is off.
