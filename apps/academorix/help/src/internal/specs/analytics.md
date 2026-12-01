# Academorix analytics catalog

The one list of every figure Academorix shows: what it means, where its data comes from, who
sees it and where it is placed. A metric that is not in this file is not shown anywhere.

- **Phase 1** — this catalog, the console analytics kit, role dashboards (owner/admin, branch
  manager, front desk, coach, finance, medical) and list-page KPI strips. Served by the typed,
  fixture-backed `AnalyticsApi` (`packages/academorix/api/src/core/insights/analytics.ts`), derived from Reports internals.
- **Phase 2** — rebuild Reports on the same definitions; give `services/academorix/insights/reports` the endpoints
  the phase-1 methods need and map them in `packages/academorix/api/src/core/http/routes.ts`.
- **Phase 3** — restrained stats in the mobile apps (family, coach, athlete).

## Legend

| Column               | Meaning                                                                                                                  |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `ID`                 | Stable id `<area>.<metric>`; used by the kit, filters and tests                                                          |
| Definition / formula | How it is computed; rates are 0–1, shown as whole %; money is integer minor units                                        |
| Source data          | Entity · API method · fixture that holds the records                                                                     |
| Dimensions           | Breakdowns / filters it supports (branch, team, coach, sport, season, date…)                                             |
| Roles                | O owner · A admin · BM branch manager · FD front desk · F finance · C coach · M medical staff · Ath athlete · Fam family |
| Placement            | **D** role dashboard · **S** list-page strip · **R** report · **App** mobile · none                                      |
| Cadence              | live · daily · weekly · monthly                                                                                          |
| Data today           | ✅ exists and computed (domain fn / API method) · 🟡 raw data exists, not computed · ❌ no data                          |

⚠ = special-category data (medical, safeguarding): aggregate counts only, never per person,
never on family or coach surfaces unless the owning service's `AGENTS.md` PII table allows it,
never in analytics events.

---

## 1. Enrollment & CRM

| ID                          | Metric                     | Definition / formula                                               | Source data                                           | Dimensions                     | Roles       | Placement                  | Cadence | Data today                                                                        |
| --------------------------- | -------------------------- | ------------------------------------------------------------------ | ----------------------------------------------------- | ------------------------------ | ----------- | -------------------------- | ------- | --------------------------------------------------------------------------------- |
| `crm.leads_new`             | New leads                  | Leads created in period                                            | `Lead` · `adminLeads` · fixtures/enrollment           | branch, sport, source, date    | O A BM FD   | D (O/A/BM), S Leads        | daily   | ✅ `enrollmentStats.newLeads` (30d)                                               |
| `crm.leads_open`            | Open leads                 | Leads not won/lost                                                 | `Lead.stage` · `adminLeads`                           | branch, sport, stage, owner    | O A BM FD   | S Leads                    | live    | 🟡                                                                                |
| `crm.leads_by_stage`        | Leads by stage             | Count per stage (enquiry → trial → offer → enrolled, lost)         | `Lead.stage`                                          | branch, sport                  | O A BM      | S Leads, R                 | live    | ✅ `enrollmentFunnel`                                                             |
| `crm.leads_by_source`       | Leads & wins by source     | Leads and won leads per `source`                                   | `Lead.source`                                         | source, date                   | O A BM      | R, D (O/A)                 | monthly | ✅ `runReport(enrollment_funnel).bySource`, `enrollmentStats.bySource`            |
| `crm.funnel`                | Enrollment funnel          | Reach per step: enquiry → trial → offer → enrolled (`funnelReach`) | `Lead` · `enrollmentFunnel()` (domain/reports/funnel) | branch, sport, source, 90d     | O A BM      | D chart (O/A/BM), R        | weekly  | ✅ `analyticsOverview.funnel`, `enrollmentStats.funnel`                           |
| `crm.conversion`            | Lead → enrolled conversion | Enrolled ÷ leads created in period                                 | `Lead`                                                | branch, sport, source          | O A BM      | D, R                       | monthly | ✅ `enrollmentStats.conversion` (90d)                                             |
| `crm.lead_response_time`    | Time to first contact      | Median (first activity − created)                                  | `Lead` activity log                                   | branch, owner                  | O A BM      | R                          | weekly  | 🟡                                                                                |
| `crm.lost_reasons`          | Lost reasons               | Count of lost leads by reason                                      | `Lead.lostReason`                                     | branch, source                 | O A BM      | R                          | monthly | 🟡                                                                                |
| `crm.trials_booked`         | Trials booked              | Trial bookings in period                                           | `Trial` · trials API · fixtures/trials                | branch, sport, team, date      | O A BM FD C | S Trials                   | daily   | 🟡                                                                                |
| `crm.trials_attended`       | Trial attendance           | Attended ÷ booked (no-shows separate)                              | `Trial.status` (attended / no_show)                   | branch, sport, coach           | O A BM FD   | S Trials, R                | weekly  | 🟡                                                                                |
| `crm.trial_no_shows`        | Trial no-shows             | Trials with status `no_show`                                       | `Trial.status`                                        | branch, date                   | O A BM FD   | S Trials                   | daily   | 🟡                                                                                |
| `crm.trial_conversion`      | Trial → offer → enrolled   | Enrolled ÷ attended trials                                         | `Trial`, `Offer`, `Registration`                      | branch, sport, coach           | O A BM      | R                          | monthly | 🟡                                                                                |
| `crm.offers_open`           | Offers awaiting reply      | Offers sent, not accepted/declined/expired                         | `Offer` · fixtures/enrollment                         | branch, team                   | O A BM      | S Leads                    | live    | 🟡                                                                                |
| `crm.offer_acceptance`      | Offer acceptance rate      | Accepted ÷ decided offers                                          | `Offer.status`                                        | branch, team                   | O A BM      | R                          | monthly | 🟡                                                                                |
| `crm.waitlist_size`         | Waitlist                   | Waiting entries; oldest wait in days                               | `WaitlistEntry` · fixtures/enrollment                 | branch, team, sport            | O A BM FD   | S Trials, R                | live    | 🟡                                                                                |
| `crm.registrations_new`     | New registrations          | Athletes registered/enrolled in period                             | `Registration`, `Enrollment` · fixtures/athletes      | branch, sport, team, date      | O A BM      | D KPI (O/A/BM), S Athletes | daily   | ✅ `analyticsOverview.newRegistrations`, `enrollmentStats.newRegistrations` (30d) |
| `crm.registrations_pending` | Registrations to review    | Public registrations awaiting approval                             | `Registration.status`                                 | branch                         | O A BM FD   | S Athletes                 | live    | 🟡                                                                                |
| `crm.active_athletes`       | Active athletes            | Athletes with an active enrolment, not archived                    | `Athlete`, `Enrollment`                               | branch, sport, team, age group | O A BM      | D KPI, S Athletes          | live    | ✅ `analyticsOverview.activeAthletes`, `adminOverview.kpis.activeAthletes`        |
| `crm.retention`             | Retention                  | Share of a cohort still training (75-day rollover gap)             | `Enrollment` · `retentionReport()`                    | join month, branch, sport      | O A BM      | D KPI (O/A/BM), R          | monthly | ✅ `analyticsOverview.retention` (6m), `runReport(retention)`                     |
| `crm.churn`                 | Churn per month            | Athletes who left each month ÷ active at start                     | `retentionReport().churn`                             | month, branch, sport           | O A BM      | R                          | monthly | ✅                                                                                |
| `crm.cohorts`               | Retention cohorts          | Cohort grid by join month                                          | `retentionReport().cohorts`                           | join month                     | O A BM      | R                          | monthly | ✅                                                                                |
| `crm.families_active`       | Active families            | Households with ≥1 active athlete                                  | `Household`, `Enrollment` · households API            | branch                         | O A BM FD   | S Families                 | live    | 🟡                                                                                |
| `crm.siblings`              | Multi-child families       | Households with ≥2 active athletes                                 | `Household`                                           | branch                         | O A         | S Families                 | live    | 🟡                                                                                |

## 2. Attendance

| ID                        | Metric                          | Definition / formula                                                                                                | Source data                                                     | Dimensions                                | Roles                    | Placement                             | Cadence | Data today                                                                                        |
| ------------------------- | ------------------------------- | ------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- | ----------------------------------------- | ------------------------ | ------------------------------------- | ------- | ------------------------------------------------------------------------------------------------- |
| `att.rate`                | Attendance rate                 | (present + late) ÷ countable marks (`summariseAttendance`)                                                          | `AttendanceSheet.marks` · registers · fixtures/world, registers | branch, team, coach, sport, athlete, date | O A BM C Fam (own child) | D KPI (O/A/BM/C), S Registers, R, App | daily   | ✅ `analyticsOverview.attendanceRate`, `attendanceStats.rate`, `attendanceAnalytics.summary.rate` |
| `att.rate_delta`          | Rate vs previous period         | rate − previous same-length period (pts)                                                                            | `attendanceAnalytics.previous`                                  | as `att.rate`                             | O A BM C                 | D, R                                  | daily   | ✅ `ownerSnapshot.attendance.delta`                                                               |
| `att.trend_weekly`        | Weekly attendance trend         | `attendanceTrend()` per ISO week, 12 weeks                                                                          | registers                                                       | branch, team, coach                       | O A BM C                 | D chart, R                            | weekly  | ✅ `analyticsOverview.attendanceWeekly`, `attendanceStats.weekly`                                 |
| `att.present`             | Present                         | Marks `present`                                                                                                     | `AttendanceMark.status`                                         | as `att.rate`                             | O A BM C                 | R                                     | daily   | ✅ `AttendanceSummary.present`                                                                    |
| `att.late_rate`           | Late rate                       | late ÷ attended                                                                                                     | `AttendanceMark.status = late`                                  | as `att.rate`                             | O A BM C                 | R                                     | weekly  | ✅ `AttendanceSummary.lateRate`                                                                   |
| `att.absent`              | Absent (unexcused)              | Marks `absent`                                                                                                      | `AttendanceMark.status`                                         | as `att.rate`                             | O A BM C                 | R                                     | daily   | ✅ `AttendanceSummary.absent`                                                                     |
| `att.excused`             | Excused                         | Marks `excused` (excluded from rate denominator)                                                                    | `AttendanceMark.status`                                         | as `att.rate`                             | O A BM C                 | R                                     | weekly  | ✅ `AttendanceSummary.excused`                                                                    |
| `att.no_shows`            | No-shows                        | Confirmed RSVP, marked absent; `noShowRate` = no-shows ÷ confirmed                                                  | `Rsvp` + marks                                                  | team, coach, athlete                      | O A BM C                 | R, S Registers                        | weekly  | ✅ `AttendanceSummary.noShows/noShowRate`                                                         |
| `att.rsvp_accuracy`       | RSVP accuracy                   | Confirmed RSVPs that turned up ÷ confirmed                                                                          | `Rsvp`, marks                                                   | team, coach                               | O A BM C                 | R                                     | weekly  | ✅ `AttendanceSummary.rsvpAccuracy`                                                               |
| `att.rsvp_pending`        | RSVPs pending                   | Pending RSVPs for upcoming sessions (`summarizeRsvps`)                                                              | `Rsvp.status`                                                   | team, date                                | O A BM C                 | D (C), App (C)                        | live    | ✅ `adminOverview.kpis.pendingRsvps`, `coachToday.pendingRsvps`                                   |
| `att.walk_ins`            | Walk-ins                        | Marked present without an RSVP                                                                                      | marks vs `Rsvp`                                                 | team, venue                               | O A BM FD C              | R                                     | weekly  | ✅ `AttendanceSummary.walkIns`                                                                    |
| `att.streak`              | Attendance streak               | Current / best run of attended sessions (`attendanceStreaks`)                                                       | marks per athlete                                               | athlete                                   | C Ath Fam (own child)    | App (Fam/Ath), athlete detail         | live    | ✅ `athleteAttendance.streaks`                                                                    |
| `att.dropout_risk`        | Drop-out risk                   | Explainable signals: rate drop (last 4w vs 4 before), missed in a row, no-shows, declines, low rate (`dropoutRisk`) | marks, RSVPs                                                    | team, coach, branch                       | O A BM C                 | D (C), S Athletes, R                  | daily   | ✅ `attendanceStats.atRisk`, `attendanceAnalytics.risk`, `ownerSnapshot.attendance.atRisk`        |
| `att.registers_due`       | Registers due                   | Past sessions whose sheet is `draft` / not taken                                                                    | `AttendanceSheet.state`                                         | coach, team, date                         | O A BM C                 | D (C), S Registers, App (C)           | live    | ✅ `attendanceStats` (due), `coachToday.attendanceDue`                                            |
| `att.registers_submitted` | Registers submitted / confirmed | Sheets `submitted` / `confirmed` in period                                                                          | `AttendanceSheet.state`                                         | coach, team                               | O A BM                   | S Registers                           | daily   | ✅ `attendanceStats` (submitted, confirmed)                                                       |
| `att.registers_on_time`   | Registers on time               | Sheets with `submittedAt` ≤ session end + 24h ÷ sheets                                                              | `AttendanceSheet.submittedAt`, event end                        | coach, branch                             | O A BM                   | R                                     | weekly  | 🟡                                                                                                |
| `att.by_team`             | Attendance by team              | `groupAttendance()` by team                                                                                         | registers                                                       | team                                      | O A BM C                 | D (C chart), R                        | weekly  | ✅ `attendanceStats` per-team rates, `attendanceAnalytics.groups`                                 |
| `att.by_method`           | Check-in method mix             | Share of marks by `method` (manual / qr / nfc / self)                                                               | `AttendanceMark.method`                                         | venue, team                               | O A BM FD                | R                                     | monthly | 🟡                                                                                                |
| `att.athlete_rate`        | Athlete attendance rate         | `att.rate` for one athlete                                                                                          | `athleteAttendance`, `ChildSummary.attendanceRate`              | athlete                                   | C Ath Fam                | App, athlete detail                   | live    | ✅                                                                                                |

## 3. Finance & commerce

All money is integer minor units in the tenant currency, formatted with `formatMoney`.
Revenue/arrears figures need `reports.finance` (owner, admin, finance).

| ID                       | Metric                   | Definition / formula                                                 | Source data                                          | Dimensions              | Roles    | Placement                     | Cadence | Data today                                                                                     |
| ------------------------ | ------------------------ | -------------------------------------------------------------------- | ---------------------------------------------------- | ----------------------- | -------- | ----------------------------- | ------- | ---------------------------------------------------------------------------------------------- |
| `fin.invoiced`           | Invoiced                 | Sum of invoice totals issued in period                               | `Invoice` · ledger · fixtures/commerce               | month, branch, plan     | O A F    | D (F), S Invoices, R          | monthly | ✅ `revenueSeries()`, `financeStats` (MTD), `ownerSnapshot.collections`                        |
| `fin.collected`          | Collected                | Ledger collections (`COLLECTION_KINDS`) in period                    | ledger txns · fixtures/commerce                      | month, branch, method   | O A F    | D KPI (O/A/BM¹/F), R          | daily   | ✅ `analyticsOverview.collectedThisMonth`, `financeStats` MTD vs last month                    |
| `fin.collection_rate`    | Collection rate          | collected ÷ invoiced, same period                                    | as above                                             | month, branch           | O A F    | D (F), R                      | monthly | ✅ `runReport(revenue).collectionRate`                                                         |
| `fin.revenue_trend`      | Revenue 6 months         | Invoiced vs collected per month                                      | `revenueSeries()`                                    | month                   | O A F    | D chart (O/A/F), R            | monthly | ✅ `analyticsOverview.revenueMonthly`, `financeStats` 6-month series                           |
| `fin.outstanding`        | Outstanding              | Open invoice balances (not yet due + overdue)                        | `Invoice`                                            | branch, payer           | O A F FD | S Invoices                    | live    | ✅ `adminOverview.kpis.outstanding`                                                            |
| `fin.overdue`            | Overdue                  | Balance past due date; count of overdue invoices; delta vs 30d ago   | `Invoice.dueDate`, balance                           | branch, payer, bucket   | O A F FD | D KPI (O/A/BM¹/F), S Invoices | daily   | ✅ `analyticsOverview.overdue`, `financeStats` (vs 30d ago), `adminOverview.kpis.overdueCount` |
| `fin.ageing`             | Arrears ageing           | Overdue by bucket 0–30 / 31–60 / 61–90 / 90+ (`arrearsAgeing`)       | `Invoice`                                            | bucket, payer, branch   | O A F    | D chart (F), R                | daily   | ✅ `financeStats` ageing, `runReport(arrears)`, `ownerSnapshot.arrears.over60`                 |
| `fin.payers_in_arrears`  | Payers in arrears        | Distinct payers with an overdue invoice                              | `Invoice.payer`                                      | bucket                  | O A F    | R                             | daily   | ✅ `ownerSnapshot.arrears.payers`                                                              |
| `fin.on_time_rate`       | On-time payment rate     | Invoices paid by due date ÷ invoices due (30d)                       | `Invoice`, payments                                  | branch, plan            | O A F    | D (F)                         | weekly  | ✅ `financeStats` on-time rate                                                                 |
| `fin.payment_failures`   | Payment failures         | Failed charge attempts ÷ attempts                                    | payment attempts (commerce)                          | method, reason          | O A F    | D (F), R                      | daily   | ✅ `financeStats.cardSuccessRate` (complement; `cardFailureRate`)|
| `fin.card_success_rate`  | Card payment success     | Succeeded ÷ (succeeded + failed) card attempts the provider settled, 30d vs the 30 before (`cardSuccess`) | `payment_attempts` (commerce) → `rpt_payment_attempts` · `payment-attempt-recorded` | branch, team | O A F    | D (F)                         | daily   | ✅ `financeStats.cardSuccessRate` (needs `reports.finance`)    |
| `fin.refunds`            | Refunds                  | Count and amount refunded in period                                  | `Refund` · fixtures/commerce                         | reason, method          | O A F    | D (F), S Orders, R            | weekly  | ✅ `financeStats` refunds count + amount (30d)                                                 |
| `fin.disputes`           | Open disputes            | Card disputes open; amount at stake                                  | `Dispute` (domain/commerce/disputes)                 | status                  | O A F    | R                             | live    | 🟡                                                                                             |
| `fin.payments_due_today` | Payments due today       | Invoices due today / overdue at desk                                 | `Invoice.dueDate`                                    | branch                  | FD O A   | D (FD)                        | live    | ✅ `frontDeskToday.paymentsDue`                                                                |
| `mem.active`             | Active memberships       | Memberships `active`                                                 | `Membership.status` · fixtures/world, memberships    | plan, branch, sport     | O A BM F | S Memberships                 | live    | 🟡                                                                                             |
| `mem.past_due`           | Past-due memberships     | Memberships `past_due`                                               | `Membership.status` (present in world)               | plan, branch            | O A F FD | S Memberships                 | live    | 🟡                                                                                             |
| `mem.paused`             | Paused memberships       | Memberships `paused`                                                 | `Membership.status` (no paused rows in fixtures)     | plan                    | O A F    | S Memberships                 | live    | 🟡 (type only)                                                                                 |
| `mem.cancelling`         | Cancelling at period end | `cancel_at_period_end` set                                           | `Membership`                                         | plan                    | O A F    | S Memberships                 | live    | 🟡                                                                                             |
| `mem.mrr`                | MRR                      | Σ active memberships' plan price normalised to a month               | `Membership` + `MembershipPlan`                      | plan, branch            | O A F    | S Memberships, R              | monthly | 🟡                                                                                             |
| `shop.orders`            | Orders                   | Orders placed in period, by status                                   | `Order` (domain/commerce/orders) · fixtures/commerce | status, date            | O A F FD | S Orders                      | daily   | 🟡                                                                                             |
| `shop.aov`               | Average order value      | Σ order totals ÷ paid orders                                         | `Order`                                              | month                   | O A F    | S Orders, R                   | monthly | 🟡                                                                                             |
| `shop.to_fulfil`         | Orders to fulfil         | Paid orders not yet collected/shipped                                | `Order.status`                                       | branch                  | FD O A   | S Orders                      | live    | 🟡                                                                                             |
| `fin.discounts`          | Discounts given          | Σ discount lines (sibling, coupons) in period                        | pricing lines (domain/commerce/pricing)              | kind, plan              | O A F    | R                             | monthly | 🟡                                                                                             |
| `fin.pnl`                | P&L                      | Revenue recognised − expenses − payroll per month (`finance/pnl.ts`) | ledger, `Expense`, payroll · fixtures/finance        | month, branch           | O A F    | R (finance ops)               | monthly | ✅ finance ops P&L (link, not repeated in Reports)                                             |
| `fin.expenses`           | Expenses                 | Σ approved expenses by category                                      | `Expense` · fixtures/finance                         | category, branch, month | O A F    | R                             | monthly | 🟡                                                                                             |
| `fin.payroll_cost`       | Payroll cost             | Σ pay-run gross per month                                            | payroll (domain/finance/payroll) · fixtures/finance  | month, branch           | O F      | R                             | monthly | 🟡                                                                                             |
| `fin.wallet_balance`     | Family credit held       | Derived ledger balance of family wallets (never a column)            | ledger                                               | branch                  | O A F    | R                             | monthly | 🟡                                                                                             |

¹ Branch manager sees money KPIs only if their role holds `reports.finance` (default: no; the tile renders null).

## 4. Development

| ID                        | Metric                  | Definition / formula                                 | Source data                              | Dimensions                  | Roles            | Placement        | Cadence | Data today                           |
| ------------------------- | ----------------------- | ---------------------------------------------------- | ---------------------------------------- | --------------------------- | ---------------- | ---------------- | ------- | ------------------------------------ |
| `dev.goals_active`        | Active goals            | Goals not achieved/abandoned                         | `Goal` · goals API · fixtures/goals      | team, coach, athlete, sport | O A BM C         | S Goals overview | live    | ✅ `developmentStats.active`         |
| `dev.goals_behind`        | Goals behind            | Goals with progress below expected for elapsed time  | `Goal` progress                          | team, coach                 | O A BM C         | D (C), S Goals   | daily   | ✅ `developmentStats.behind`         |
| `dev.goals_due_soon`      | Goals due soon          | Target date within 14 days, not achieved             | `Goal.targetDate`                        | team, coach                 | C O A BM         | D (C), S Goals   | daily   | ✅ `developmentStats.dueSoon`        |
| `dev.goals_proposed`      | Goals awaiting approval | Athlete-proposed goals pending coach review          | `Goal.status`                            | coach                       | C                | S Goals          | live    | ✅ `developmentStats.proposed`       |
| `dev.goals_achieved`      | Goals achieved          | Achieved in last 30 days vs the 30 before (`goalsSettled`)      | `Goal.achievedAt`                       | team, athlete               | O A BM C Ath Fam | S Goals, App     | weekly  | ✅ `developmentStats.achieved` (30d + previous) |
| `dev.goals_missed`        | Goals missed            | Goals that passed their due date unmet, last 30 days vs the 30 before (`goalsSettled`) | `Goal.missedAt` (development, migration 13) | team          | O A BM C         | S Goals          | weekly  | ✅ `developmentStats.missed`         |
| `dev.goal_progress`       | Goal progress (athlete) | Progress % per goal                                  | `Goal`                                   | athlete                     | Ath Fam C        | App (Ath/Fam)    | live    | ✅ per-goal progress in goals API    |
| `dev.assessments_done`    | Assessments completed   | Performance-test sessions recorded in period         | performance tests · fixtures/development | team, coach, test           | O A BM C         | R                | weekly  | 🟡                                   |
| `dev.assessments_due`     | Assessments due         | Athletes without a result in the test window         | test schedule vs results                 | team, coach                 | C BM             | D (C) later      | weekly  | 🟡                                   |
| `dev.tests_improving`     | Results improving       | Share of athletes whose latest result beats previous | test results, `personal-bests.ts`        | team, test                  | O A BM C         | R                | monthly | 🟡                                   |
| `dev.personal_bests`      | Personal bests set      | PBs set in period                                    | `personal-bests.ts`                      | team, test                  | C Ath Fam        | App (Ath)        | weekly  | 🟡                                   |
| `dev.norm_percentile`     | Norm percentile         | Result vs age/sex norm (`norms.ts`)                  | results + norms                          | athlete, test               | C Ath            | athlete detail   | live    | ✅ domain `norms.ts`                 |
| `dev.pathway_progression` | Pathway progression     | Athletes moving up a pathway stage in period         | pathways · fixtures/development          | pathway, branch             | O A BM C         | R                | monthly | 🟡                                   |
| `dev.awards`              | Awards given            | Awards/badges issued in period                       | awards · fixtures/development, goals     | award, team                 | O A C Ath Fam    | R, App           | monthly | 🟡                                   |
| `dev.card_changes`        | Player-card changes     | Athletes whose card rating/tier changed in period    | player card · fixtures/player-card       | team, tier                  | C Ath            | App (Ath)        | monthly | 🟡                                   |

## 5. Safety & safeguarding ⚠

Aggregate counts only. No names, categories of concern, diagnoses or free text in any
analytics surface. Never on family or coach dashboards; medical staff see medical aggregates.

| ID                            | Metric                       | Definition / formula                                   | Source data                              | Dimensions                  | Roles            | Placement                    | Cadence   | Data today                            |
| ----------------------------- | ---------------------------- | ------------------------------------------------------ | ---------------------------------------- | --------------------------- | ---------------- | ---------------------------- | --------- | ------------------------------------- |
| `saf.incidents` ⚠             | Incidents reported           | Count in period by severity band                       | `Incident` · fixtures/safety             | branch, severity band, date | O A BM M         | D (M), R                     | weekly    | 🟡                                    |
| `saf.incidents_open` ⚠        | Incidents open               | Not closed                                             | `Incident.status`                        | branch                      | O A BM M         | D (M)                        | live      | 🟡                                    |
| `saf.injuries` ⚠              | Injuries                     | Injury records in period (count only)                  | medical · fixtures/medical               | branch, sport               | O A M            | D (M), R                     | weekly    | 🟡                                    |
| `saf.rtp_active` ⚠            | Return-to-play in progress   | Athletes in an RTP protocol (count)                    | RTP stages · fixtures/medical, safety    | branch, sport               | M (count to O/A) | D (M)                        | live      | 🟡                                    |
| `saf.rtp_cleared` ⚠           | Cleared to play              | RTP completed in period                                | RTP                                      | branch                      | M O A            | D (M)                        | weekly    | 🟡                                    |
| `saf.cases_open` ⚠            | Safeguarding cases open      | Open cases — count only                                | safeguarding cases · fixtures/safety     | branch                      | O A (DSL)        | R (restricted)               | live      | 🟡                                    |
| `saf.consent_coverage`        | Consent coverage             | Athletes with every required consent ÷ active athletes | `Consent` (safety/consent)               | branch, consent type        | O A BM           | S Athletes, R                | daily     | 🟡                                    |
| `saf.medical_forms_missing` ⚠ | Medical forms missing        | Active athletes with no current medical form (count)   | medical                                  | branch, team                | O A BM M         | S Athletes                   | daily     | 🟡                                    |
| `saf.credentials_expiring`    | Staff credentials expiring   | Credentials expiring ≤ 30d / expired                   | staff credentials (`expiresAt`)          | branch, credential type     | O A BM           | D (O/A/BM) later, staff list | daily     | 🟡                                    |
| `saf.ratio_breaches`          | Ratio warnings               | Sessions under staff-to-athlete ratio (`ratio.ts`)     | sessions + assignments                   | branch, team                | O A BM           | R                            | weekly    | 🟡                                    |
| `saf.pickups`                 | Pickups today                | Pickups completed / expected                           | pickup log · fixtures/safety, front-desk | branch                      | FD O A BM        | D (FD)                       | live      | ✅ `frontDeskToday.pickedUp`          |
| `saf.pickup_exceptions`       | Pickup exceptions            | Unauthorised / late pickups                            | pickup + access log                      | branch                      | FD O A           | D (FD) later                 | daily     | 🟡                                    |
| `saf.gate_events`             | Gate events                  | Access-log entries in/out                              | access log                               | branch, gate                | FD O A           | R                            | daily     | 🟡                                    |
| `saf.rollcall_time`           | Emergency roll-call time     | Median minutes from roll-call start to all accounted   | emergency roll calls · fixtures/safety   | branch                      | O A BM           | R                            | per drill | 🟡                                    |
| `doc.pending`                 | Documents pending            | Required documents missing / awaiting verification     | documents · fixtures/documents           | branch, type                | O A BM FD        | S Athletes (`documentAlert`) | live      | 🟡                                    |
| `doc.expired`                 | Documents expiring / expired | Expiring ≤ 30d / expired                               | document expiry                          | branch, type                | O A BM FD        | S Athletes                   | daily     | 🟡 (filter exists on `adminAthletes`) |

## 6. Operations, facilities & staff

| ID                         | Metric                  | Definition / formula                                       | Source data                                  | Dimensions             | Roles       | Placement             | Cadence | Data today                                                          |
| -------------------------- | ----------------------- | ---------------------------------------------------------- | -------------------------------------------- | ---------------------- | ----------- | --------------------- | ------- | ------------------------------------------------------------------- |
| `ops.sessions_today`       | Sessions today          | Events scheduled today                                     | events · scheduling                          | branch, venue          | FD O A BM C | D (FD), App (C)       | live    | ✅ `frontDeskToday.sessions`, `coachToday.today`                    |
| `ops.expected_today`       | Expected athletes today | Rostered + confirmed for today's sessions                  | events, rosters, RSVPs                       | branch                 | FD          | D (FD)                | live    | ✅ `frontDeskToday.expected`                                        |
| `ops.checked_in`           | Checked in today        | Athletes checked in                                        | marks / reception                            | branch                 | FD          | D (FD)                | live    | ✅ `frontDeskToday.checkedIn`                                       |
| `ops.visitors_on_site`     | Visitors on site        | Visitors signed in, not out                                | visitors (front-desk)                        | branch                 | FD          | D (FD)                | live    | ✅ `frontDeskToday.visitorsOnSite`                                  |
| `ops.sessions_delivered`   | Sessions delivered      | Sessions held in period                                    | `SessionOutcome` (domain/reports/capacity)   | branch, coach, team    | O A BM      | R                     | weekly  | ✅ via `coachUtilisation`                                           |
| `ops.sessions_cancelled`   | Sessions cancelled      | Cancelled ÷ scheduled                                      | events status                                | branch, coach, reason  | O A BM      | R                     | weekly  | ✅ via `coachUtilisation`                                           |
| `ops.coach_utilisation`    | Coach utilisation       | Sessions delivered ÷ weekly session capacity by title      | `coachUtilisation()`                         | coach, branch          | O A BM      | R                     | weekly  | ✅ `runReport(coach_utilisation)`                                   |
| `ops.venue_occupancy`      | Venue occupancy         | Attendees ÷ squad capacity over delivered sessions         | `venueOccupancy()`                           | venue, branch          | O A BM      | R                     | weekly  | ✅ `runReport(venue_occupancy)`, `ownerSnapshot.capacity.occupancy` |
| `ops.facility_utilisation` | Facility utilisation    | Hours booked ÷ open hours (`facilities/utilisation.ts`)    | bookings, hours · fixtures/facilities        | facility, branch, week | O A BM      | R (facilities report) | weekly  | ✅ facilities report                                                |
| `ops.squad_fill`           | Squad fill              | Rostered ÷ capacity across active squads                   | rosters, teams                               | team, branch, sport    | O A BM      | S (teams), R          | live    | ✅ `ownerSnapshot.capacity.rosterFill`                              |
| `ops.full_squads`          | Full squads             | Squads at capacity                                         | rosters                                      | branch, sport          | O A BM      | R                     | live    | ✅ `ownerSnapshot.capacity.fullSquads`                              |
| `ops.coach_ratio`          | Coach-to-athlete ratio  | Rostered athletes ÷ assigned coaches per session           | assignments, rosters                         | team, branch           | O A BM      | R                     | weekly  | 🟡                                                                  |
| `ops.active_teams`         | Active teams            | Teams with an active season                                | teams                                        | branch, sport          | O A BM      | D (O/A)               | live    | ✅ `adminOverview.kpis.activeTeams`                                 |
| `ops.athletes_by_sport`    | Athletes by sport       | Active athletes per sport                                  | enrolments                                   | sport                  | O A BM      | D chart option        | live    | ✅ `adminOverview.athletesBySport`                                  |
| `ops.private_sessions`     | Private sessions        | Booked / delivered / cancelled private sessions            | private sessions · fixtures/private-sessions | coach, branch          | O A BM C    | R                     | weekly  | 🟡                                                                  |
| `ops.trialists`            | Trialists active        | Athletes currently on trial                                | trials                                       | branch                 | O A BM      | D (O/A)               | live    | ✅ `adminOverview.kpis.trialists`                                   |
| `ops.staff_active`         | Active staff            | Staff with an active assignment                            | staff                                        | branch, title          | O A BM      | staff list            | live    | 🟡                                                                  |
| `ops.branch_comparison`    | Per-branch comparison   | Active athletes, attendance, collected, overdue per branch | overview internals                           | branch                 | O A         | D table (O/A)         | daily   | ✅ `analyticsOverview` per-branch rows                              |

## 7. Competition & matches

| ID                       | Metric              | Definition / formula                | Source data                            | Dimensions                | Roles            | Placement             | Cadence | Data today               |
| ------------------------ | ------------------- | ----------------------------------- | -------------------------------------- | ------------------------- | ---------------- | --------------------- | ------- | ------------------------ |
| `comp.results`           | Results W/D/L       | Count of won / drawn / lost matches | match results · fixtures/competition   | team, season, competition | O A BM C Ath Fam | S Matches, R          | weekly  | 🟡                       |
| `comp.form`              | Form (last 5)       | Last five results as W/D/L string   | results                                | team                      | C Ath Fam        | D (C), App            | live    | 🟡                       |
| `comp.goals_for_against` | Goals for / against | Σ scored / conceded; difference     | results                                | team, season              | C O A BM         | S Matches             | weekly  | 🟡                       |
| `comp.standings`         | League position     | Position from `standings.ts`        | competitions, results                  | competition, team         | C O A Ath Fam    | App, competition page | live    | ✅ domain `standings.ts` |
| `comp.fixtures_upcoming` | Upcoming fixtures   | Matches in next 14 days             | fixtures (matches)                     | team, venue, home/away    | O A BM C FD      | S Matches, App        | live    | 🟡                       |
| `comp.results_missing`   | Results to enter    | Past matches without a result       | matches                                | team, coach               | C BM             | S Matches             | daily   | 🟡                       |
| `comp.availability`      | Availability        | Available ÷ squad for next match    | RSVPs / availability                   | team                      | C                | D (C) later, App      | live    | 🟡                       |
| `comp.selection_minutes` | Selection & minutes | Appearances / minutes per athlete   | line-ups (studio lineup, match sheets) | athlete, team             | C                | R                     | monthly | 🟡                       |
| `comp.clean_sheets`      | Clean sheets        | Matches with 0 conceded             | results                                | team                      | C                | R                     | monthly | 🟡                       |

## 8. Communication & engagement

| ID                              | Metric                 | Definition / formula                                   | Source data                                                 | Dimensions             | Roles       | Placement             | Cadence | Data today                       |
| ------------------------------- | ---------------------- | ------------------------------------------------------ | ----------------------------------------------------------- | ---------------------- | ----------- | --------------------- | ------- | -------------------------------- |
| `comm.announcements_sent`       | Announcements sent     | Announcements published in period                      | announcements · fixtures/messaging, scheduling              | audience, branch       | O A BM      | R                     | weekly  | 🟡                               |
| `comm.announcement_read_rate` | Announcement read rate | Recipients with a read receipt ÷ recipients, for announcements sent in the last 30 days vs the 30 before (`announcementReadRate`) | `announcement_reads` (notifications): written when a recipient opens the announcement or reads its inbox item | announcement, audience | O A BM | D (O A), R | daily | ✅ `engagementStats.announcementReadRate` |
| `comm.response_time` | Message response time | Median seconds from a family message to the first staff reply in a direct thread, episodes opened in the last 30 days vs the 30 before (`responseTime`, `responseEpisodes`) | `messages` (sender kind, `sentAt`) · messaging | staff, branch | O A BM | D (O A), R | weekly | ✅ `engagementStats.responseTime` |
| `comm.message_read_time` | Message read time | Median seconds from a staff message to the first family read of it, messages sent in the last 30 days vs the 30 before (`readTime`) | `message_reads` (messaging): one row per message and reader, written when the reader opens or marks the thread read | staff | O A BM | D (O A), R | weekly | ✅ `engagementStats.messageReadTime` |
| `comm.threads_unanswered`       | Threads awaiting reply | Threads whose last message is from a family            | threads                                                     | staff, branch          | O A BM C FD | inbox badge           | live    | 🟡                               |
| `comm.notification_delivery` | Notification delivery | Delivered ÷ attempted, by channel (push / email / SMS / WhatsApp), last 30 days vs the 30 before; attempted = sent, delivered, opened, read, failed or bounced (queued and skipped are not attempts) (`deliveryOutcomes`) | `deliveries` (notifications): channel, status | channel | O A | D (O A), R | daily | ✅ `engagementStats.notificationDelivery` |
| `comm.notification_failures` | Delivery failures | Failed or bounced attempts, per channel (`deliveryOutcomes.failed`) | `deliveries` | channel | O A | R | daily | ✅ `engagementStats.notificationDelivery[].failed` |
| `comm.app_active_families` | App-active families | Guardians with at least one app session in 30 days ÷ guardians with an active child link, vs the 30 before (`appActiveFamilies`) | `app_sessions` (activity): one row per member, surface and UTC day, written by an activity ping | none (tenant-wide) | O A | D (O A), R | weekly | ✅ `engagementStats.appActiveFamilies` |
| `comm.doc_signature_completion` | Signature completion   | Signed ÷ requested signature packets                   | documents/signatures · fixtures/documents                   | document, branch       | O A BM FD   | S Families, R         | daily   | 🟡                               |
| `comm.contact_opt_outs`         | Contact opt-outs       | Guardians who opted out of a channel                   | contact preferences                                         | channel                | O A         | R                     | monthly | 🟡                               |

## 9. Wearables (Footbar)

Wearable data is personal data under the wearable consent: only athletes with consent count;
team figures are aggregates.

| ID                      | Metric                    | Definition / formula                                | Source data                                                | Dimensions     | Roles     | Placement             | Cadence     | Data today                |
| ----------------------- | ------------------------- | --------------------------------------------------- | ---------------------------------------------------------- | -------------- | --------- | --------------------- | ----------- | ------------------------- |
| `wear.connected`        | Connected athletes        | Athletes with an active Footbar connection          | `footbarStatus`, `footbarIntegration` · fixtures/wearables | team, branch   | O A BM C  | integration page      | live        | ✅ `footbarIntegration()` |
| `wear.consent_coverage` | Wearable consent coverage | Consented ÷ athletes on wearable teams              | wearable consent                                           | team           | O A BM C  | integration page, R   | daily       | 🟡                        |
| `wear.sessions_synced`  | Sessions synced           | Wearable sessions uploaded in period; sync failures | `wearableSessions`                                         | team, athlete  | C O A     | R                     | weekly      | ✅ `wearableSessions`     |
| `wear.distance`         | Distance per session      | Σ metres covered                                    | `WearableSessionDetail`                                    | athlete, event | C Ath Fam | App (Ath), event page | per session | ✅ `wearableSession`      |
| `wear.sprints`          | Sprints / top speed       | Sprint count; max speed                             | `WearableSessionDetail`                                    | athlete, event | C Ath     | App (Ath)             | per session | ✅                        |
| `wear.load`             | Session load              | Load score per session                              | `WearableSessionDetail`                                    | athlete, event | C Ath     | App (Ath)             | per session | ✅                        |
| `wear.team_load`        | Team load (weeks)         | Weekly team load and spread                         | `teamLoad`                                                 | team, week     | C         | App (C), team page    | weekly      | ✅ `teamLoad`             |
| `wear.event_load`       | Event load                | Per-athlete load for one session                    | `eventLoad`                                                | event          | C         | App (C), event page   | per session | ✅ `eventLoad`            |
| `wear.load_spike`       | Load spike                | Acute (7d) ÷ chronic (28d) load > 1.5               | wearable sessions                                          | athlete, team  | C         | App (C) later         | daily       | 🟡                        |

---

## Placement map

Dashboards stay lean: one KPI strip (≤ 6) + 2–3 charts. List strips: 3–5 KPIs, each click
applies the matching list filter. Phase-1 status: role dashboards built for owner/admin, branch
manager, front desk, coach, finance, medical; list strips built on all ten list pages below.

### Owner / admin

- **KPI strip:** `crm.active_athletes` · `att.rate` · `fin.collected` (this month) · `fin.overdue` · `crm.registrations_new` · `crm.retention` — `analyticsOverview`
- **Charts:** `att.trend_weekly` (12 weeks) · `fin.revenue_trend` (6 months) · `crm.funnel` (90d)
- **Table:** `ops.branch_comparison`
- **Reports:** every report (`attendance`, `revenue`, `arrears`, `retention`, `coach_utilisation`, `venue_occupancy`, `enrollment_funnel`) + P&L in finance ops
- **Mobile:** none (console role)

### Branch manager

- Same strip, charts and reports as owner/admin, scoped to their branch (grants → `scope_path`).
  Money tiles (`fin.collected`, `fin.overdue`) render only with `reports.finance`; otherwise the
  strip shows `att.dropout_risk` and `att.registers_due` in their place.
- No per-branch comparison table (one branch).

### Front desk

- **KPI strip (today):** `ops.sessions_today` · `ops.expected_today` · `ops.checked_in` · `saf.pickups` · `ops.visitors_on_site` · `fin.payments_due_today` — `frontDeskToday`
- **Charts:** none (a today list is the chart)
- **Strips:** Families, Trials, Orders (read-only counts)
- **Reports:** none by default

### Coach (own teams only)

- **KPI strip:** `att.rate` (my teams) · `att.registers_due` · `att.dropout_risk` · `dev.goals_behind` · `dev.goals_due_soon` · `comp.form` (last 5)
- **Charts:** `att.by_team` · `att.trend_weekly` (my teams)
- **Strips:** Registers, Goals overview, Matches
- **Reports:** attendance (own teams)
- **Mobile (phase 3):** team `att.rate`, `att.registers_due`, `att.rsvp_pending`; `wear.team_load` where Footbar is on

### Finance

- **KPI strip:** `fin.collected` vs `fin.invoiced` (MTD) · `fin.collection_rate` · `fin.overdue` · `fin.on_time_rate` · `fin.refunds` — `financeStats`
- **Charts:** `fin.revenue_trend` (collected vs invoiced, 6 months) · `fin.ageing` buckets
- **Strips:** Invoices, Memberships, Orders
- **Reports:** revenue, arrears, P&L, expenses, payroll

### Medical staff ⚠

- **KPI strip (counts only):** `saf.injuries` · `saf.rtp_active` · `saf.rtp_cleared` · `saf.incidents_open` · `saf.medical_forms_missing`
- **Charts:** none in phase 1
- Never shown to coach or family surfaces; no drill-down to names from analytics.

### Athlete (mobile, phase 3)

- `dev.goal_progress` · `att.streak` · `wear.load` (last session, if connected); `dev.personal_bests` later.

### Family (mobile, phase 3)

- Per child: `att.streak` (+ `att.athlete_rate`) · next payment (from `FamilyOverview.openInvoices`) · `comp.form` for the child's team optional.

### List-page strips

| List page      | KPIs (click = filter)                                                                                         |
| -------------- | ------------------------------------------------------------------------------------------------------------- |
| Athletes       | `crm.active_athletes` · `crm.registrations_new` · `att.dropout_risk` · `doc.expired` · `saf.consent_coverage` |
| Families       | `crm.families_active` · `crm.siblings` · `fin.overdue` (payers) · `comm.doc_signature_completion`             |
| Registers      | `att.registers_due` · `att.registers_submitted` · `att.rate` · `att.no_shows`                                 |
| Memberships    | `mem.active` · `mem.past_due` · `mem.paused` · `mem.cancelling` · `mem.mrr`                                   |
| Leads          | `crm.leads_new` · `crm.leads_open` · `crm.conversion` · `crm.offers_open`                                     |
| Trials         | `crm.trials_booked` · `crm.trials_attended` · `crm.trial_no_shows` · `crm.waitlist_size`                      |
| Matches        | `comp.fixtures_upcoming` · `comp.results` (W/D/L) · `comp.goals_for_against` · `comp.results_missing`         |
| Goals overview | `dev.goals_active` · `dev.goals_behind` · `dev.goals_due_soon` · `dev.goals_proposed` · `dev.goals_achieved`  |
| Orders         | `shop.orders` · `shop.to_fulfil` · `shop.aov` · `fin.refunds`                                                 |
| Invoices       | `fin.outstanding` · `fin.overdue` · `fin.invoiced` (month) · `fin.collection_rate`                            |

---

## Existing endpoints today

**`ReportsApi`** (`packages/academorix/api/src/core/insights/reports.ts`, fixture adapter in the generated fixture client, `packages/academorix/api/src/core/generated/fixture-client.ts`):
`reportCatalog`, `attendanceAnalytics` (summary, previous, trend, groups, risk, table),
`athleteAttendance` (summary, streaks, trend, risk, sessions), `runReport` (7 report keys),
`exportReport` (CSV, audited), `savedReports` / `saveReport` / `removeSavedReport`,
`reportRecipients`, `reportSchedules` / `saveReportSchedule` / `previewReportDigest`,
`ownerSnapshot` (attendance 30d + delta + at-risk, collections, arrears, capacity).

**`AnalyticsApi`** (`packages/academorix/api/src/core/insights/analytics.ts`, phase 1, fixture only): `analyticsOverview`,
`attendanceStats`, `financeStats`, `enrollmentStats`, `developmentStats`, `frontDeskToday`.

**Other summary reads:** `adminOverview` (kpis, 8-week attendance, 6-month revenue, athletes by
sport), `coachToday` (registers due, pending RSVPs), `family` (child attendance rate, open
invoices), wearables `teamLoad` / `eventLoad` / `footbarIntegration`.

**`services/academorix/insights/reports`** (Encore, own read models fed by `attendance-submitted`,
`session-changed`, `invoice-changed`, `athlete-registered`, `enrollment-changed`,
`scope-changed`): `GET /reports/catalog`, `GET /reports/attendance`,
`GET /reports/athletes/:athleteId/attendance`, `POST /reports/run`, `POST /reports/export`,
`GET /reports/snapshot`, `GET|POST /reports/saved`, `DELETE /reports/saved/:id`,
`GET /reports/recipients`, `GET|POST /reports/schedules`,
`GET /reports/schedules/:scheduleId/digest`, cron `reports-digests` (15 min), internal
`sync*` / `ingest*`. Known gaps: late/excused/RSVP need `syncRegister`; CRM leads have no event.

**`http/routes.ts`:** `reports` is in `DEFAULT_HTTP_SERVICES`. The `AnalyticsApi` methods are
mapped in `http/routes-engage.ts`: `analyticsOverview`, `attendanceStats`, `financeStats` and
`enrollmentStats` call `services/academorix/insights/reports/src/modules/analytics/actions/analytics.action.ts`, and `developmentStats` composes
development's goals overview. `attendanceAnalytics` (routes-engage.ts) and `athleteAttendance`
(routes-care.ts) are mapped too. The Phase-2 capture (payment attempts, message read times, delivery outcomes, app sessions,
announcement reads, goal settled dates) is listed below.

## Phase 2 — endpoints needed

Status (2026-10-24): these endpoints exist on `services/academorix/insights/reports` (`analytics.ts`) and are mapped in `packages/academorix/api/src/core/http/routes-engage.ts`; the fixture adapter (the generated fixture client, `packages/academorix/api/src/core/generated/fixture-client.ts`) now serves only fixture mode and tests. The service reads the owning services through `/internal/reports/*`. The table keeps the design notes; payment attempts (2.20) and goal achieved / missed dates (2.20) are now captured; message read times, delivery outcomes, app sessions and announcement reads (2.20) are captured too and surface on `engagementStats`:

| Contract method (`AnalyticsApi`) | Proposed endpoint                                          | Reads from                                                                                                | Notes                                                                                                                                                                                                                   |
| -------------------------------- | ---------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `analyticsOverview(q)`           | `GET /reports/analytics/overview?branchScopeId=`           | registers + sessions (attendance), enrolments (people), ledger + invoices (commerce/finance), leads (CRM) | Money fields null without `reports.finance`. The per-branch rows come from the same read, grouped by branch.                                                                                                            |
| `attendanceStats(q)`             | `GET /reports/analytics/attendance?branchScopeId=&teamId=` | registers, sessions, staff assignments                                                                    | Coaches: their own teams only (from grants, never from `teamId`).                                                                                                                                                       |
| `financeStats(q)`                | `GET /reports/analytics/finance?branchScopeId=`            | invoices, the ledger (refund txns)                                                                        | `reports.finance`. The **card-payment success rate** (`cardSuccessRate`) comes from `payment_attempts` stored by `services/academorix/money/commerce` from `payment_intent.succeeded` / `.payment_failed` and fed to reports as `payment-attempt-recorded`; on-time payment stays beside it. |
| `enrollmentStats(q)`             | `GET /reports/analytics/enrollment?branchScopeId=`         | leads (+ `/internal/reports/leads`), enrolments                                                           | Also needs the CRM's own permission.                                                                                                                                                                                    |
| `developmentStats(q)`            | `GET /reports/analytics/development?teamId=`               | `services/academorix/coaching/player-development` goals (+ assessments)                                                              | Needs an `/internal/reports/goals` read on development. Goals keep `achievedAt` and `missedAt`; `teamGoals` returns the settled counts for the last 30 days and the 30 before, which feed the previous value of "achieved" and "missed".                                                      |
| `engagementStats()` | `GET /reports/analytics/engagement` | `services/academorix/comms/messaging`, `services/platform/notifications`, `services/platform/activity`, `services/academorix/academy/people` (guardian links) through `/internal/*/reports/*` | `reports.view`. Counts and medians only, never a body, title, name or id. A source that is down answers null for its figures; the rest still shows. |
| `frontDeskToday()`               | `GET /front-desk/today` on `services/academorix/academy/reception`           | reception board, invoices due                                                                             | Better owned by front-desk than by reports. It is one call that composes the board's totals and the invoices due today.                                                                                                 |

Map the existing ones as well, as `ready` routes (the `reports` service is switched off until its read models are complete): `reportCatalog` → `GET /reports/catalog`, `attendanceAnalytics` → `GET /reports/attendance`, `athleteAttendance` → `GET /reports/athletes/:athleteId/attendance`, `runReport` → `POST /reports/run`, `exportReport` → `POST /reports/export`, `ownerSnapshot` → `GET /reports/snapshot`, saved reports, recipients, schedules and digest preview.

Data that doesn't exist yet (❌ in the tables above) and that phase 2 has to capture before it can be measured:

- ~~payment attempts and failures~~ (captured, row 2.20: `payment_attempts`);
- ~~message read and response timestamps~~ (captured, row 2.20: `message_reads`; response time derives from `messages`);
- ~~notification delivery outcomes per channel, beyond the delivery log~~ (served, row 2.20: grouped read of `deliveries`);
- ~~app sessions (active families)~~ (captured, row 2.20: `app_sessions`);
- ~~announcement reads~~ (captured, row 2.20: `announcement_reads`);
- facility open hours per venue (for true utilisation);
- ~~achieved and missed dates on goals~~ (captured, row 2.20: `goals.missed_at`; `achieved_at` existed).

The owner's scope rule for branch managers also needs a grant change. In fixtures the branch-manager grant is tenant-wide, so their dashboard opens on "All branches" and narrows through the scope switcher. A real branch-level grant makes the server restrict it without a filter.

## Rules

1. **Derived at read time.** Every figure comes from the owning module's records through the
   pure functions in `@academorix/domain` (`reports/*` and friends). No copied reporting store;
   `services/academorix/insights/reports` read models are rebuilt from owners' events. A corrected register or a
   refund corrects every figure.
2. **Money** is integer minor units, formatted only with `formatMoney` in the tenant currency.
3. **Tenant and scope come from the session** (`AuthData`), never from query input.
4. **Role scoping:** coach → own teams; branch manager → their branch subtree; money needs
   `reports.finance`; CSV/schedules need `reports.export` (audited).
5. **Special-category data** (medical, safeguarding, wearables under consent) appears only as
   aggregate counts, only to roles the owning service's `AGENTS.md` PII table allows, and never
   in product-analytics events (`packages/figentra/analytics`).
6. **One definition per ID.** Dashboards, strips, reports, digests and mobile use the same
   function for the same ID; a new metric is added here first.
