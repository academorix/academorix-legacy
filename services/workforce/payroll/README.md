# payroll

Pay profiles, the payroll preview, pay runs (delivered sessions to payslips, four-eyes approval,
the bank CSV / UAE WPS exports, the ledger accrual and payment postings) and a member's pay for the
staff file, carved out of `pay/finance` (ACA-2800, HIGH: money and PII). The rules are finance's,
moved unchanged.

Behind `carve.payroll.enabled` (global, off in every environment, production included). Off: every
endpoint answers `failed_precondition` (`payroll_carve_off`) and finance keeps serving from its own
tables. On: the academy's first authorised call copies its pay profiles and runs from finance once
(ids kept, `copy.function.ts`), then this service owns them; finance's public paths forward here
for one release, each use logged as deprecated.

## Endpoints (internal only; tenant and caller from AuthData, every permission checked here)

| Endpoint | Finance's public path (the alias) | Permission |
| --- | --- | --- |
| `GET /internal/payroll/pay-profiles` | `GET /finance/pay-profiles` | payroll.view |
| `POST /internal/payroll/pay-profiles` | `POST /finance/pay-profiles` | payroll.manage |
| `GET /internal/payroll/preview?month=` | `GET /finance/payroll/preview` | payroll.view |
| `GET /internal/payroll/pay-runs[/:id]` | `GET /finance/pay-runs[/:id]` | payroll.view |
| `POST /internal/payroll/pay-runs` | `POST /finance/pay-runs` | payroll.prepare |
| `POST /internal/payroll/pay-runs/:id/adjustments` | `POST /finance/pay-runs/:id/adjustments` | payroll.prepare |
| `PUT /internal/payroll/pay-runs/:id/approve` | `PUT /finance/pay-runs/:id/approve` | payroll.approve, never the preparer |
| `GET /internal/payroll/pay-runs/:id/export-state` | (part of `POST /finance/pay-runs/:id/export`) | payroll.export |
| `POST /internal/payroll/pay-runs/:id/export-file` | (finance's export worker) | payroll.export |
| `POST /internal/payroll/pay-runs/:id/exported` | (finance's export worker) | payroll.export |
| `PUT /internal/payroll/pay-runs/:id/paid` | `PUT /finance/pay-runs/:id/paid` | payroll.export |
| `GET /internal/payroll/staff/:staffId/pay` | (finance's staff file) | masked pay only with payroll.view |

The queued export (a background job in finance's worker, with the second-factor step-up) stays in
finance: it asks payroll for the file (`export-file`, the one call that carries full bank values,
in memory, as the same member), stores it in platform/files for that member alone and has payroll
record the export (`exported`: the run moves to exported; the audit keeps who, format, file name
and headcount, never a value).

## What payroll still reads from finance

`finance.payrollSettings` (the two WPS settings, finance owns `finance.*`), `finance.payrollRegisters`
(the attendance-register read model finance's subscription fills) and, once per academy,
`finance.exportPayroll` (the copy source).

## Tables

`pay_profiles`, `pay_runs` (same columns and ids as finance migration 1), `payroll_copies` (one row
per academy once copied), and the write infrastructure `payroll_idempotency`, `event_outbox`,
`ledger_postings` (payroll accrued / paid postings staged for commerce's ledger, delivered after
commit, retried by `payroll-deliver`), plus the global ids-only `known_tenants`. Tenant-owned
tables: RLS ENABLE + FORCE. Tenant erasure anonymises the pay records (statutory) and deletes the
rest; `payroll-retention-sweep` purges the anonymised records after `retention.financial.years`.

## Left in finance for the follow-up

The staff file's four tables (`staff_documents`, `staff_experience`, `staff_benefits`,
`staff_achievements`: they also read expenses), the public `/payroll/*` paths and the console
migration to them, and the drop of finance's old `pay_profiles` / `pay_runs` once the flag has been
on in production for a release.
