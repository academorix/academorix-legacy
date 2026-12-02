# finance — agent notes

- Money goes through `tx.post()` (staged, then commerce's `postLedger`); never write a balance.
- Bank details and MOL ids are PII: reads use `maskIban` / `maskTail`; only `exportPayRun`
  (payroll.export, audited with format + headcount only) returns them in full.
- Approvals are four-eyes via the domain's `expenseDecisionBlocker` / `payRunApprovalBlocker`.
- Responses are the `@academorix/api` `FinanceApi` shapes (`wire.ts`, pinned by
  `services/platform/service-kit/contracts-finance.test.ts`); names are added by `present.ts` from tenancy's
  context + staff directory and identity's contacts, loaded OUTSIDE a writeOp transaction.
- An export's file is built in memory and returned — never stored (not in
  `financial_idempotency`, not in the outbox); the writeOp only moves the status and audits.
- Recurring templates raise submitted expenses lazily (expenses / recurring reads, template
  save), idempotent by `generated` under a per-template advisory lock.

- Payroll carve (ACA-2800, HIGH): pay profiles, pay runs and their exports are also served by
  `services/workforce/payroll` behind `carve.payroll.enabled` (global, off everywhere, production
  included). Off → finance serves them from its own tables exactly as before. On → the public
  `/finance/pay-profiles`, `/finance/payroll/preview` and `/finance/pay-runs*` endpoints forward to
  payroll (each use logged as deprecated; permissions are checked again there), the queued pay-run
  export stays in this service's worker and asks payroll for the file, and the staff file reads a
  member's pay from payroll. Finance keeps `payrollSettings`, `payrollRegisters` and `exportPayroll`
  (internal, `payroll-feed.action.ts`) for payroll to read. The old tables stay one release; change
  payroll rules in payroll once the flag is on.

## PII

| Data                                                            | Table                                    | Class    | Notes                                                 |
| --------------------------------------------------------------- | ---------------------------------------- | -------- | ----------------------------------------------------- |
| Staff bank details (IBAN, account name, bank, WPS routing code) | `pay_profiles.bank`                      | pii      | masked on every read; full only in bank / WPS exports |
| UAE MOL personal number                                         | `pay_profiles.wps_person_id`             | pii      | masked (`•••• 0050`)                                  |
| Staff display name, pay rates, payslips                         | `pay_profiles`, `pay_runs`               | internal | payroll.view only                                     |
| Receipts (file refs), vendor tax numbers                        | `expenses.receipt`, `vendors.tax_number` | internal | files via platform files later                        |
| Reimbursed staff user id                                        | `expenses.payee_user_id`                 | internal | four-eyes check                                       |
| Mileage journey (ACA-1507, flag `finance.mileageClaims`): two place names, venue ids, one-way metres, return or not, the rate a km | `expense_mileage` (migration 9, RLS ENABLE + FORCE) | internal | the claimant (own claims only) and `expenses.view` in the branch; never a coordinate or route; the amount is the server's (integer minor units, half up); a claim is always the caller's own staff record; deleted with its expense |
| Recurring payee (vendor / staff id + reimbursed user id)        | `recurring_expenses.payee_*`             | internal | expenses.view to read, expenses.manage to edit        |
| Staff HR documents: kind, title, last 4 of the number, issue / expiry dates, scan file id | `staff_documents` | pii | payroll.view to read, payroll.manage to write; never the full number; scan readable with payroll.view |
| Staff benefits (insurer / provider, yearly value, leave days, renewal) | `staff_benefits` | internal | payroll.view / payroll.manage |
| Staff experience (organisations, roles, dates), achievements / milestones | `staff_experience`, `staff_achievements` | internal | structure.view or payroll.view to read, structure.edit to write |
| Staff names / titles, user names (read per request, not stored) | — (tenancy / identity)                   | internal | shown on payslips, expenses, runs                     |
| Queued background-job input (ACA-2467): a pay run's bank / WPS file export request and a ledger journal export's period and options, the starter's AuthData | `job_inputs` (migration 7, RLS ENABLE + FORCE, tenant from `app.tenant_id`) | pii | the owning job's academy only (its worker runs as the starter); never returned, logged or audited (ids and counts only); deleted when the job completes; after a failure kept (resumable) up to 24 h for \"Try again\", then deleted on a successful retry, the member's Discard or the 24 h purge (hourly `finance-job-inputs-sweep`, which also takes orphans; `lib/job-inputs.ts`) |
