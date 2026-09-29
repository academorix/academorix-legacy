# finance — agent notes

- Money goes through `tx.post()` (staged, then commerce's `postLedger`); never write a balance.
- Bank details and MOL ids are PII: reads use `maskIban` / `maskTail`; only `exportPayRun`
  (payroll.export, audited with format + headcount only) returns them in full.
- Approvals are four-eyes via the domain's `expenseDecisionBlocker` / `payRunApprovalBlocker`.

## PII

| Data                                                            | Table                                    | Class    | Notes                                                 |
| --------------------------------------------------------------- | ---------------------------------------- | -------- | ----------------------------------------------------- |
| Staff bank details (IBAN, account name, bank, WPS routing code) | `pay_profiles.bank`                      | pii      | masked on every read; full only in bank / WPS exports |
| UAE MOL personal number                                         | `pay_profiles.wps_person_id`             | pii      | masked (`•••• 0050`)                                  |
| Staff display name, pay rates, payslips                         | `pay_profiles`, `pay_runs`               | internal | payroll.view only                                     |
| Receipts (file refs), vendor tax numbers                        | `expenses.receipt`, `vendors.tax_number` | internal | files via platform files later                        |
| Reimbursed staff user id                                        | `expenses.payee_user_id`                 | internal | four-eyes check                                       |
