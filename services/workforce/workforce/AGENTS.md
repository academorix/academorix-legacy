# workforce — agent notes

The duty rota, swaps and cover, availability and leave, and clocking (README.md lists the
endpoints). Server only, behind the `workforce` module flag.

- Tenant comes from `AuthData` only (`withTenant`, RLS ENABLE + FORCE on every table). The staff
  member on a self endpoint is `a.userID` (`selfCaller()`), never a request field. A manager acts
  on someone else only through the `workforce.manage` endpoints, which name the staff member in the
  path or body.
- Endpoint files are named `api*.ts`; no `orm.em` in them (use `withTenant`). Authorise
  (`selfCaller` / `viewerCaller` / `managerCaller` / `readerCaller`), then `await assertModuleOn(a)`,
  then `idempotent()`. Public ids at the boundary (`wsh_`, `wsa_`, `wsw_`, `wav_`, `wlr_`, `wlb_`,
  `wck_`); a venue is a scheduling resource id (`res_`), a staff member a user id (`usr_`).
- Who may work a shift is decided in one place: `eligibility.ts` `assertCanWork` (approved leave,
  availability windows, overlapping live assignments), with the pure half in
  `rules-eligibility.ts`. A manager's assignment and an approved swap both call it; do not
  re-implement it in an endpoint. A swap approval reassigns in ONE `withTenant` transaction.
- Availability semantics are written once, in `rules-eligibility.ts` (a date overrides the week;
  `available: false` blocks; with open windows the shift must lie inside their union; no windows =
  available). The availability endpoints only store windows.
- Used leave days are computed from approved requests, never stored; a balance row holds only the
  entitlement.
- `workforce_clock_events` is append-only: no endpoint updates or deletes a row. Position is read
  at the clock event only and reduced to `at_venue` (yes / no / null) and `distance_m`; the
  latitude and longitude of a phone are never stored, logged, audited or returned. No trail, no
  biometrics. `proof` is `{}`, or the presence proof's ids, yes and time (`presence.ts` `ClockProof`).
- Presence proof (ACA-1975, CTO decision 26 Nov, `docs/presence-proof.md`): `api-presence.ts`, pure rules in
  `rules-presence.ts`, the one spend in `presence.ts` `spendProof` (inside the caller's transaction). The phone's
  biometric check runs on the phone only; the server verifies a signature and keeps a yes / no, the device id and the
  time. Never store, log, audit or return a signature, a biometric value or a match score. A challenge is answered once,
  a proof spent once, by its own person, for the purpose and subject inside the signed text. W5 refuses a key the proof
  could not verify with (`parsePublicKey`: P-256 SPKI or raw point, RSA 2048+).
- Timesheets are never stored: `rules-timesheet.ts` pairs them from the clock on every read
  (`api-timesheet.ts`). The internal contract calls (`timesheets`, `onDuty`, shapes in
  `services/platform/service-kit/contracts/workforce.ts`) take the tenant from the calling service's AuthData; that
  service authorises its own reader. Change a contract shape only with its version and its readers.
- Audit (through `audit-publish.ts`): `workforce_shift.created | assigned | confirmed | cancelled`,
  `workforce_swap.asked | accepted | declined | cancelled | approved | rejected`,
  `workforce_availability.saved`, `workforce_leave.requested | approved | declined | cancelled`,
  `workforce_leave_balance.set`, `workforce_clock.recorded`,
  `workforce_task.created | updated | completed | reopened | cancelled`,
  `workforce_task_template.created | updated | archived | applied`,
  `workforce_template.created | updated | archived | applied`, `workforce_rota.published` (with
  `overridden`, `overriddenKinds` and the manager's reason when warnings were overridden),
  `workforce_presence.proved | recorded_manually | used`, `workforce_handover.sent | read | purged`,
  `workforce_member.erased`. Ids, kinds, states, flags and counts only; never a coordinate, a note's
  text, a leave reason, a task's title or a task template's name or lines.
- Duty tasks (`api-tasks.ts`, pure rules in `rules-tasks.ts`, shape `WorkforceTaskWire`): whose a task
  is lives in `isTaskFor` (named person, else whoever has a live assignment on its shift); state changes
  in `taskTransition`. A task of someone else is `workforce_task_not_found`. A shift task is narrowed by
  venue reach; a task with no shift is staff-level and is not.
- Task templates and opening / closing checklists (ACA-937, `api-task-templates.ts`,
  `api-checklists.ts`, pure rules in `rules-task-templates.ts`, migration 5): a template is a named list of
  1 to 30 task lines, kind `tasks`, `opening` or `closing`; an opening or closing checklist names its venue
  and goes only on that venue's shifts (`fitsShift`). Applying a template writes one ordinary duty task per
  line on the shift (`template_id`, `checklist`, `position` set), for whoever is on it; ticking a line is the
  duty-task endpoint, so whose a line is stays in `isTaskFor`. A template is applied to a shift once while
  its lines are live (the partial unique index `workforce_tasks_template_once_uq` backs the check). A
  checklist is never stored as its own row: `groupChecklists` groups the lines by shift and template on
  every read. Templates are archived, never deleted; editing one never rewrites tasks already applied.
- Insight and hours to pay (ACA-937, `api-insight.ts`, pure numbers in `rules-insight.ts`): read-only,
  for `workforce.view` / `workforce.manage`, narrowed by venue reach. Both read the timesheets paired from
  the clock (`api-timesheet.ts` `loadSheetData` / `narrowSheetData`). HOURS ONLY: minutes per person and
  counts; no rate, amount or currency is read or answered here. Pay stays in `services/money/finance`,
  which reads hours through the internal `timesheets` contract call. Do not add a money field here.
- Publish gate (CTO ruling 26 Nov, ACA-1340): severities live in `rules-plan.ts` (`RULED_MODES`,
  `publishReadiness`) and the academy's `workforce.rota.*Rule` settings. A `block` is never
  overridden by `force`; only warnings are. Do not add a client-side recomputation of the gate: the
  console reads `planCheck.publish`.
- Shift handover (ACA-1507, `api-handover.ts`): behind the module AND the capability flag
  `workforce.handover` (`assertHandoverOn`, after `assertModuleOn`; off everywhere). The author is
  always `selfCaller()`'s staff id; the shift must be their own live assignment, not cancelled, inside
  its window (`rules-handover.ts` `handoverOpen`). One per person per shift (unique index). The note
  is cleaned and refused when it names a child's health (`healthTermsIn`, English / Arabic / Russian):
  that is an incident report. Readers: author, recipient, `workforce.view` holders in venue reach; only
  the recipient marks it read. A handover with no recipient goes to the venue's next shift
  (`takenOver`): everyone with a live assignment on a shift that is not cancelled at that venue,
  starting from an hour before the handed-over shift ends until 12 hours after, gets it in the inbox
  and the first of them to read it marks it read. Only a handover sent with no recipient is to the
  next shift (`to_next_shift`, migration 8): a named recipient's link cleared by their erasure never
  re-addresses it. `workforce_handovers` is kept 90 days (`expires_at`); reads never show
  one past it and `handover-retention.ts` deletes it daily (tenant ids from
  `workforce_handover_tenants_due`, deleted inside each academy's RLS context).
- Error codes are `workforce_*` in `packages/academorix/domain/src/core/errors/error-codes-academy-care.error.ts`
  (registered up front; a new one is added there with its first use).
- Staff status (ACA-1837, `api-status.ts`): the person is `a.userID` (`selfCaller()`), never a request
  field; every endpoint calls `assertModuleOn` then `assertStatusOn` (flag `workforce.staffStatus`, off
  everywhere, refusal `workforce_status_off`) before `idempotent()`. A word is one of four closed
  words, always stored with its clearing instant; reads ignore a word past it and `status-sweep.ts`
  removes it. What a family or the front desk gets is `{ staffId, word }` and nothing else: never add
  a field that could name a place, a session, a shift, a leave kind or a time of day to
  `ReachableStaffWire`. Which staff a family member may see is scheduling's `familyCoaches` (the
  caller's own person links), never a request field. Audit: `workforce_status.set | cleared |
  auto_changed`.
- Secrets: none.

## Known limits (decisions to confirm)

- Scope is the academy setting `workforce.rota.branchManagersSeeAll` (default true, lead ruling 19
  Nov). The tables are tenant-owned; the guards ask `can(a, key, null)` ("held anywhere"). On (default):
  a manager or viewer at a branch reaches the whole academy's rota. Off: the rota endpoints narrow to
  the venues whose scheduling scope path lies inside a scope where the caller holds the permission
  (`authz.ts` `venueReach` / `assertVenueReach`, pure core in `rules-reach.ts`; owners and admins with
  academy-wide grants still see everything). Guarded: `createShift`, `listShifts`, `assignShift`,
  `cancelShift`, `listSwaps` (view holders), `approveSwap`, `rejectSwap` (both shifts of the request),
  `listClock` (view holders: by the shift's venue; an event with no shift only with an academy-wide
  reach; a person's own events always) and `clockManual` (when a shift is named). A record out of reach is
  `not_found` (`workforce_shift_not_found`, `workforce_swap_not_found`, `workforce_venue_not_found`),
  never permission_denied. NOT narrowed, because they are staff-level and not venue-level: leave,
  availability and leave balances; a manual clock entry that names no shift; a staff member's own
  rota, swaps and clock. The setting is lockable (Ops can write "off" and lock it); nothing it does
  loosens a check.
- Missing location is the academy setting `workforce.clock.missingLocation` (`flag` default, `refuse`
  stricter; an academy may pick `refuse` over a platform `flag`, never the reverse). `flag`: a phone
  clock-in with no reading at all is recorded with `weak_location`. `refuse`: the decision is in
  `rules-clock.ts` `decidePhoneClock` (`refused: "location_required"`), answered as
  `workforce_location_required` (failed_precondition) before anything is written. A merely imprecise
  reading (wide accuracy circle that could still reach the venue) and a venue with no pin are never
  refused. It applies to every phone clock-in with no reading, including one with no shift or on an
  off-site / remote shift.
- The venue is checked to exist (scheduling `venue` resource) when a shift is created.
- Assignment and swaps use user ids of people who hold a staff role now (`iam.activeStaff`).

## Account erasure (`member-erasure.ts`)

On `identity.account-erased`, in every academy with records about the person
(`workforce_tenants_of_user`, tenant ids only):

| Records | What happens |
| --- | --- |
| availability windows, leave entitlements, the staff status row | deleted |
| a live assignment | released, person link cleared; a future shift left with nobody goes back to `open` |
| an unfinished swap or cover offer naming the person | cancelled; then both person links, the responder and the reason are cleared |
| leave requests | a waiting one is cancelled; staff link and note cleared; the dates, kind, days and state stay as history |
| clock events | staff link, `at_venue`, `distance_m`, the phone's time, the manual-entry reason and `proof` cleared; instant, kind, method, flags and shift stay (the academy's hours record keeps its shape) |
| handovers | the person's own (as author) deleted; as recipient or reader, the link cleared (`to_next_shift` stays false: never re-addressed to the venue's next shift, so only the author and `workforce.view` still read it) |
| the person as a manager (`assigned_by`, `decided_by`, `responded_by`, `set_by`, `entered_by`) | cleared |
| duty tasks | a task given to the person with no shift is deleted; an open shift task naming them is cancelled; their name and tick (`done_by`) are cleared on every task |
| bound phones, presence challenges | deleted |
| presence proofs | the person, the recording manager and the manager's reason cleared; the yes / no, method, device id, purpose and time stay |
| `workforce_shifts.created_by`, `workforce_tasks.created_by` | kept (ids that point at the anonymised user) |

One `workforce_member.erased` audit event per academy, counts only. Tenant erasure deletes every
row of every table.

## PII

| Data | Where | Class | Notes |
| --- | --- | --- | --- |
| Who is on which shift (staff user id, shift, times, venue) | `workforce_assignments`, `workforce_shifts` | internal | staff ids only; the rota is visible to `workforce.view` holders, a staff member sees their own |
| Swap and cover requests (both staff ids, the reason, a manager's decision note) | `workforce_swaps` | personal | the reason and note are the people's own words; the asker, the taker and managers; never in audit |
| Availability windows (weekday / date, minutes, note) | `workforce_availability` | personal | the staff member's own and `workforce.view` holders; the note is free text, never in audit; deleted on account erasure |
| Leave requests (kind, dates, days, note, decision) | `workforce_leave_requests` | personal | a sick day says something about health but holds no diagnosis; the note is free text, kept out of audit (the audit records ids, kind, state, days); the staff member and `workforce.view` holders; note cleared on account erasure |
| Leave entitlements (days per year and kind) | `workforce_leave_balances` | internal | the staff member and `workforce.view` holders; deleted on account erasure |
| Clock events: kind, method, server time, the phone's time, offline marker, flags, manual reason, who entered it | `workforce_clock_events` | personal | the staff member's hours; own rows and `workforce.view` holders; append-only; in audit as ids, kind, method and flags |
| Duty tasks (title, due date, state, the person it names, who ticked it, the template line and checklist it came from) | `workforce_tasks` | internal | the academy's own words, never a child's name; the person sees their own, `workforce.view` holders all; never the title in audit; erased as above |
| Task templates and checklists (name, kind, venue, the lines) | `workforce_task_templates` | internal | the academy's own words, never a person or a child; `workforce.view` / `workforce.manage` holders (venue reach); the lines and name never in audit; kept on account erasure (no person in them), deleted on tenant erasure |
| Hours to pay and the insight (worked, planned and overtime minutes per staff id; counts) | computed on read from `workforce_clock_events`, `workforce_shifts`, `workforce_tasks` | personal | never stored; `workforce.view` / `workforce.manage` holders in venue reach; minutes only, no rate or amount; the staff member reads their own hours at `GET /workforce/timesheet` |
| Presence proof (ACA-1975): a yes / no, method, device id, purpose, subject, the server's time, what spent it; a manager's reason for a manual entry; challenges (random bytes, 60 s) | `workforce_presence_proofs`, `workforce_presence_challenges` | personal | the person's own phone answers; never a signature, a biometric value or a match result (the OS check stays on the phone); the yes / no is read by the clock and the inspection handshake through the contract; the reason is in the audit of a manual entry; erased as above |
| Staff status: the word shown (on the pitch, in a session, off today, at a tournament), when it was set and when it clears, the choice of a status worked out from the schedule | `workforce_staff_status` | internal | the staff member, `workforce.view` holders and, as the WORD only, `workforce.status.view` holders (a family member: only the coaches of their own children's teams); never a place, session, shift, leave kind or reason; clears itself and is swept; deleted on account erasure; audit records ids and words |
| Clock place check: at the venue yes / no and the distance in metres | `workforce_clock_events.at_venue`, `.distance_m` | personal | computed from a position read at the clock event only; the position itself is never stored, logged or audited; no trail, no biometrics; cleared on account erasure |
| Shift handover: the four checks, the note, author / recipient / reader ids | `workforce_handovers` | personal | the author's words about the venue and shift (never a child's health: refused); author, recipient (or, sent with none, the venue's next-shift people) and `workforce.view` in venue reach; a recipient's erasure never widens it; never in audit (ids, checks, has-note only); kept 90 days; the author's erasure deletes it |
