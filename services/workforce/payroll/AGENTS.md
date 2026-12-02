# payroll — agent notes

- Carved from `pay/finance` (ACA-2800, HIGH). The rules are finance's, moved unchanged
  (`actions/payroll.action.ts`, `services/present.service.ts`, `actions/op.action.ts`); change them
  here only once the flag is on.
- Behind `carve.payroll.enabled` (global, off everywhere, `#lib/carve-flags`). Off → every
  endpoint is `failed_precondition` (`payroll_carve_off`) and writes nothing. `requireCarve` runs
  AFTER the permission check in every endpoint (the first authorised call copies the academy's rows
  from finance), so an unauthorised caller never triggers a copy. Never forward back to finance
  from here: finance's public paths forward here when the flag is on, so a forward back could loop.
- Tenant and caller from AuthData only; no endpoint takes a tenant id. Endpoints are internal
  (`/internal/payroll/*`); the public paths are finance's aliases for one release.
- Money is integer minor units. Bank details and MOL ids are PII: reads use `maskIban` /
  `maskTail`; only `buildPayRunExport` returns them in full (payroll.export, in memory, to
  finance's export worker; never stored here, never in the idempotency table, never logged).
  The pay-run audit records who, format, file name and headcount only.
- Ledger postings are staged in the write's transaction (`tx.post`) and delivered to commerce after
  commit; never write a balance. Approvals are four-eyes via the domain's `payRunApprovalBlocker`.
- Finance's copies of `pay_profiles` / `pay_runs` stay one release; dropping them is the follow-up
  after the flag is on in production. Turning the flag off again serves finance's old rows, so
  anything written while it was on is missing there (see the note in `1_payroll.down.sql`).
- Not run: the tests of this carve were written, not run (owner rule 1 Dec); migrations, isolation
  and carve tests are in `src/__tests__` and finance's `src/__tests__/payroll-carve.test.ts`.

## PII

| Data | Table | Class | Notes |
| --- | --- | --- | --- |
| Staff bank details (IBAN, account name, bank, WPS routing code) | `pay_profiles.bank` | pii | masked on every read; full only in the bank / WPS export file (payroll.export, audited) |
| UAE MOL personal number | `pay_profiles.wps_person_id` | pii | masked (`•••• 0050`) |
| Staff display name, pay rates, payslips | `pay_profiles`, `pay_runs` | internal | payroll.view only |
| Staged audit events, ledger postings | `event_outbox`, `ledger_postings` | internal | ids, amounts (integer minor units) and memos; no bank value |
