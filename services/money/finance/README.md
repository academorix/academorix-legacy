# finance

Expenses, vendors and categories, pay profiles, pay runs, bank / WPS exports and the P&L. Rules
are `@academorix/domain` (`finance/*`). Nothing here stores a balance: every money effect is a
balanced posting on the ONE ledger in `commerce`.

**Postings.** A write stages its ledger postings in `ledger_postings` in the same transaction as
the record change, the durable idempotency row and the audit event (outbox). After COMMIT they
are delivered to `commerce.postLedger` (idempotent on the posting key: `expense_accrued:exp_…`,
`payroll_paid:prn_…:<branch>`); the `finance-deliver` cron (5 min) retries anything pending. So
an approval never exists without its accrual reaching the ledger, and a retry never posts twice.

| Endpoint                                    | Method      | Path                                | Gate                                                                           |
| ------------------------------------------- | ----------- | ----------------------------------- | ------------------------------------------------------------------------------ |
| `financeSettings` / `updateFinanceSettings` | GET / PATCH | `/finance/settings`                 | expenses.manage (policy, vendor rule, WPS ids)                                 |
| `financeSetup`                              | GET         | `/finance/setup`                    | expenses.submit, payroll.view or finance.manage; pickers + the caller's `can`  |
| `categories` / `saveCategory`               | GET / POST  | `/finance/categories`               | expenses.submit / expenses.manage                                              |
| `vendors` / `saveVendor`                    | GET / POST  | `/finance/vendors`                  | expenses.submit / expenses.manage                                              |
| `expenses` / `expense`                      | GET         | `/finance/expenses[/:id]`           | expenses.view (withScope), else a submitter's own; raises due recurring        |
| `recurringExpenses` / `saveRecurringExpense` | GET / POST | `/finance/recurring`                | expenses.view / expenses.manage; save raises what is due                       |
| `submitExpense`                             | POST        | `/finance/expenses`                 | expenses.submit at the branch; VAT split + reclaim decided now                 |
| `decideExpenses`                            | POST        | `/finance/expenses/decide`          | expenses.approve; four eyes, own reimbursement, `approve_large` over AED 5,000 |
| `payExpenses`                               | POST        | `/finance/expenses/pay`             | expenses.pay                                                                   |
| `payProfiles` / `savePayProfile`            | GET / POST  | `/finance/pay-profiles`             | payroll.view / payroll.manage — IBAN + MOL id masked on read                   |
| `payrollPreview`                            | GET         | `/finance/payroll/preview?month=`   | payroll.view; nothing saved                                                    |
| `payRuns` / `payRun`                        | GET         | `/finance/pay-runs[/:id]`           | payroll.view                                                                   |
| `preparePayRun`                             | POST        | `/finance/pay-runs`                 | payroll.prepare; creates or recalculates the month's draft                     |
| `adjustPayRun`                              | POST        | `/finance/pay-runs/:id/adjustments` | payroll.prepare; draft only; `add` or `remove`                                 |
| `approvePayRun`                             | PUT         | `/finance/pay-runs/:id/approve`     | payroll.approve; never the preparer                                            |
| `exportPayRun`                              | POST        | `/finance/pay-runs/:id/export`      | payroll.export; bank CSV or UAE WPS SIF (the only place full bank data leaves; never stored) |
| `markPayRunPaid`                            | PUT         | `/finance/pay-runs/:id/paid`        | payroll.export; after export                                                   |
| `staffFile`                                 | GET         | `/finance/staff/:staffId/file`      | structure.view or payroll.view; HR documents, benefits, pay, payslips (payroll.view), expenses (expenses.view), experience + achievements |
| `saveStaffDocument` / `saveStaffBenefit`    | POST        | `/finance/staff/:staffId/{documents,benefits}` | payroll.manage; number kept as last 4; scan = caller's clean `staff_document` upload |
| `saveStaffExperience` / `saveStaffAchievement` | POST     | `/finance/staff/:staffId/{experience,achievements}` | structure.edit; no future dates                                  |
| `archiveStaffFileEntry`                     | PUT         | `/finance/staff/:staffId/file/:section/:entryId/archive` | as the section's write; archive, never delete; a repeat is a no-op |
| `pnl`                                       | GET         | `/finance/pnl`                      | reports.finance or finance.manage; from `commerce.ledgerTransactions`          |
| `exportLedgerJournal`                       | GET         | `/finance/ledger/export?from&to&format=csv` | reports.finance or finance.manage; one CSV row per ledger entry (debit / credit, cost centre, reference); built in memory, audited with period + row count only; read in pages of 2,000; > 50,000 transactions is refused |
| `budgets`                                   | GET         | `/finance/budgets?period`                   | expenses.manage; budget cells (branch × category × month) under the caller's scopes |
| `saveBudget`                                | POST        | `/finance/budgets`                          | expenses.manage at the branch; sets one branch × category × month cell (0 clears); the overview's `budgets` compares them with the ledger's actuals |
| `deliverPending`                            | POST        | `/internal/finance/deliver`         | internal (cron)                                                                |

**Views.** Responses are the `@academorix/api` `FinanceApi` shapes (`wire.ts`). Names come per
request from `tenancy.context` (branches, reporting currency), `tenancy.staffDirectory` (staff
names / titles) and `identity.contacts` (user names) — read-only, degrading to ids / "Unknown".

**Staff file (spec 056 §13, Staff 360 / Coach 360).** `staff-file.ts` keeps the HR file next to
pay (D13: benefits are payroll scope): `staff_documents` (passport, visa, CV, contract … with
expiry; the scan is a private `staff_document` file attached to the staff member, readable with
payroll.view), `staff_experience`, `staff_benefits` (insurance, flights, leave … with yearly value
and renewal) and `staff_achievements` (achievements + milestones). Academy-level, keyed by the staff
id (tenancy owns the staff record), RLS ENABLE + FORCE, archived never deleted. A staff member is
known when tenancy's directory lists them or finance already pays them.

**Delivered sessions.** `preparePayRun` reads the period's sessions from
`scheduling.sessionsBetween` (sessions listing the coach; first coach = head, others assistant)
and takes a submitted / confirmed register (`attendance-submitted`, kept in `registers`) as
evidence, through the domain's `deliveredSessions`.

**Hourly pay and overtime (ACA-1346, W9).** A pay profile's `hourlyRateMinor` (migration 8; 0 = not
paid by the hour; omit it on save to keep the stored rate) pays approved hours on top of any salary,
session rate or commission. The academy's rule is ten `finance.payroll.hours.*` settings (written
with payroll.manage, Ops may set the platform default) with the UAE defaults of the CTO decision of
26 Nov: 8 h a day, 48 h a week, 2 h less on the listed Ramadan dates, overtime + 25% (+ 50% from
10 pm to 4 am), and rest-day / public-holiday work paid + 50% or owed a substitute rest day; a
premium can't be set below its default. `rules-hours.ts` splits each person's closed timesheet
stretches into regular, overtime, night overtime and rest-day minutes (the ISO week is counted from
its Monday, so a week across two months is judged the same in both runs; open stretches are held
and named on the payslip) and prices them in integer minor units; `payroll-hours.ts` feeds the
lines through `calculatePayslip` (hours and overtime are WPS variable income) and gives them the
line kinds `hours` / `overtime` with hours, the hourly rate and the clock event refs. Timesheets
come from workforce's internal `timesheets` call (contract v1, hours only, never a rate); until that
call is on this branch's base `readTimesheets` answers "not connected", and a preview or run with
an hourly profile refuses (`finance_api_not_allowed_now`) rather than paying hourly staff nothing.

Events: subscribes `attendance-submitted`; publishes `audit-recorded` (`expense.*`, `vendor.saved`,
`pay_profile.saved`, `pay_run.*`, `settings.updated`, `staff_record.saved` / `staff_record.archived`). Crons: `finance-deliver` (5 min).
Secrets: none.

## Finance overview (OPS, 2026-10-03) — `overview.ts`

`GET /finance/overview?from&to&branchId` (`financeOverview`, finance.manage): P&L from commerce's
ledger (internal `ledgerTransactions`, never its database; rows parsed by the domain's
`ledgerTransactionOf`), cost-centre paths attributed to their branch id, branch names from
`tenancy.context`, ledger balance, payables / net wages / reclaimable VAT, and the expense queue counts.

