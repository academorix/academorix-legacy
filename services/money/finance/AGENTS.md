# finance — agent notes

- Money goes through `tx.post()` (staged, then commerce's `postLedger`); never write a balance.
- Bank details and MOL ids are PII: reads use `maskIban` / `maskTail`; only `exportPayRun`
  (payroll.export, audited with format + headcount only) returns them in full.
- Approvals are four-eyes via the domain's `expenseDecisionBlocker` / `payRunApprovalBlocker`.
- Responses are the `@academorix/api` `FinanceApi` shapes (`wire.ts`, pinned by
  `services/lib/contracts-finance.test.ts`); names are added by `present.ts` from tenancy's
  context + staff directory and identity's contacts, loaded OUTSIDE a writeOp transaction.
- An export's file is built in memory and returned — never stored (not in
  `financial_idempotency`, not in the outbox); the writeOp only moves the status and audits.
- Recurring templates raise submitted expenses lazily (expenses / recurring reads, template
  save), idempotent by `generated` under a per-template advisory lock.

## PII

| Data                                                            | Table                                    | Class    | Notes                                                 |
| --------------------------------------------------------------- | ---------------------------------------- | -------- | ----------------------------------------------------- |
| Staff bank details (IBAN, account name, bank, WPS routing code) | `pay_profiles.bank`                      | pii      | masked on every read; full only in bank / WPS exports |
| UAE MOL personal number                                         | `pay_profiles.wps_person_id`             | pii      | masked (`•••• 0050`)                                  |
| The academy's WPS employer MOL id + routing code, expense policy | Settings Service keys `finance.wpsEmployerId`, `.wpsEmployerRoutingCode`, `.approvalThresholdMinor`, `.receiptRequiredOverMinor` (legacy `finance_settings` until moved) | internal | employer identifiers, not a person; `expenses.manage` edits through `PATCH /finance/settings`; history + audit from the framework |
| Staff display name, pay rates, payslips                         | `pay_profiles`, `pay_runs`               | internal | payroll.view only                                     |
| Receipts (file refs), vendor tax numbers                        | `expenses.receipt`, `vendors.tax_number` | internal | files via platform files later                        |
| Reimbursed staff user id                                        | `expenses.payee_user_id`                 | internal | four-eyes check                                       |
| Recurring payee (vendor / staff id + reimbursed user id)        | `recurring_expenses.payee_*`             | internal | expenses.view to read, expenses.manage to edit        |
| Staff HR documents: kind, title, last 4 of the number, issue / expiry dates, scan file id | `staff_documents` | pii | payroll.view to read, payroll.manage to write; never the full number; scan readable with payroll.view |
| Staff benefits (insurer / provider, yearly value, leave days, renewal) | `staff_benefits` | internal | payroll.view / payroll.manage |
| Staff experience (organisations, roles, dates), achievements / milestones | `staff_experience`, `staff_achievements` | internal | structure.view or payroll.view to read, structure.edit to write |
| Staff names / titles, user names (read per request, not stored) | — (tenancy / identity)                   | internal | shown on payslips, expenses, runs                     |
