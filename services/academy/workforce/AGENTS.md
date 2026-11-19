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
  biometrics. `proof` stays `{}` until W5.
- Audit (through `audit-publish.ts`): `workforce_shift.created | assigned | confirmed | cancelled`,
  `workforce_swap.asked | accepted | declined | cancelled | approved | rejected`,
  `workforce_availability.saved`, `workforce_leave.requested | approved | declined | cancelled`,
  `workforce_leave_balance.set`, `workforce_clock.recorded`, `workforce_member.erased`. Ids, kinds,
  states, flags and counts only; never a coordinate, a note's text or a leave reason.
- Error codes are `workforce_*` in `packages/academorix/domain/src/error-codes-academy-care.ts`
  (registered up front; a new one is added there with its first use).
- Secrets: none.

## Known limits (decisions to confirm)

- Scope: the tables are tenant-owned, so `workforce.manage` / `workforce.view` held at a branch
  reach the whole academy's rota. A venue's scope path is not checked on create / assign. Tightening
  this means a `scope_path` on shifts (a later migration) and `can(a, key, venue.scopePath)`.
- The venue is checked to exist (scheduling `venue` resource) when a shift is created; its scope
  grants are not.
- Assignment and swaps use user ids of people who hold a staff role now (`iam.activeStaff`).

## Account erasure (`member-erasure.ts`)

On `identity.account-erased`, in every academy with records about the person
(`workforce_tenants_of_user`, tenant ids only):

| Records | What happens |
| --- | --- |
| availability windows, leave entitlements | deleted |
| a live assignment | released, person link cleared; a future shift left with nobody goes back to `open` |
| an unfinished swap or cover offer naming the person | cancelled; then both person links, the responder and the reason are cleared |
| leave requests | a waiting one is cancelled; staff link and note cleared; the dates, kind, days and state stay as history |
| clock events | staff link, `at_venue`, `distance_m`, the phone's time, the manual-entry reason and `proof` cleared; instant, kind, method, flags and shift stay (the academy's hours record keeps its shape) |
| the person as a manager (`assigned_by`, `decided_by`, `responded_by`, `set_by`, `entered_by`) | cleared |
| `workforce_shifts.created_by` | kept (an id that points at the anonymised user) |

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
| Clock place check: at the venue yes / no and the distance in metres | `workforce_clock_events.at_venue`, `.distance_m` | personal | computed from a position read at the clock event only; the position itself is never stored, logged or audited; no trail, no biometrics; cleared on account erasure |
