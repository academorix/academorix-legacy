# reports

Attendance analytics and the report catalog — revenue, arrears ageing (finance-restricted),
retention, coach utilisation, occupancy, the enrollment funnel — over READ MODELS built from
the owners' events in this service's own database (reports never query another service's
database), CSV export (audited), saved reports and scheduled e-mail digests. Every figure uses
`@academorix/domain` `reports/*`, the same definitions as the console, mobile and e-mails.
A caller's reports cover the teams under their grants (a branch manager sees their branch).

| Endpoint              | Method | Path                                      | Auth     | Notes                                                                    |
| --------------------- | ------ | ----------------------------------------- | -------- | ------------------------------------------------------------------------ |
| `reportCatalog`       | GET    | `/reports/catalog`                        | yes      | `reports.view`; finance reports locked without `reports.finance`         |
| `attendanceAnalytics` | GET    | `/reports/attendance`                     | yes      | filters + `groupBy` + `coachStaffId`                                     |
| `athleteAttendance`   | GET    | `/reports/athletes/:athleteId/attendance` | yes      | streaks, risk, sessions                                                  |
| `runReport`           | POST   | `/reports/run`                            | yes      | revenue / arrears need `reports.finance`; ACA-3966: rows that name people come 200 a page (`cursor`, `page`), each page counted per member (40 in 10 minutes, then `rate_limited`), every run returning person rows audited `report.viewed` (counts only) |
| `exportReport`        | POST   | `/reports/export`                         | yes      | `reports.export`; RFC 4180; audited `report.exported`                    |
| `recordReportPrint`   | POST   | `/reports/print`                          | yes      | `reports.export`; records Print / save as PDF before the print window opens; audited `report.exported` (format `print`); ACA-3228 reason step when the rows name people |
| `termReviewAthletes`  | GET    | `/reports/term-review/athletes`           | yes      | `reports.view`; athletes on teams under the caller's grants              |
| `termReview`          | GET    | `/reports/athletes/:athleteId/term-review` | yes     | row 2.33: attendance + development's family-visible block; `audience` staff / family |
| `exportTermReview`    | POST   | `/reports/athletes/:athleteId/term-review/export` | yes | `reports.export`; CSV, or the review for the console's PDF print; audited `report.exported` (ids + counts); ACA-3228 reason step for both formats |
| `ownerSnapshot`       | GET    | `/reports/snapshot`                       | yes      | money tiles null without `reports.finance`                               |
| `savedReports`        | GET    | `/reports/saved`                          | yes      | own or shared                                                            |
| `saveReport`          | POST   | `/reports/saved`                          | yes      |                                                                          |
| `removeSavedReport`   | DELETE | `/reports/saved/:id`                      | yes      | owner (or owner / admin); schedules go with it                           |
| `reportRecipients`    | GET    | `/reports/recipients`                     | yes      | `reports.export`; staff whose iam grants include `reports.view`          |
| `reportSchedules`     | GET    | `/reports/schedules`                      | yes      |                                                                          |
| `saveReportSchedule`  | POST   | `/reports/schedules`                      | yes      | recipients checked in iam; another member's schedule: academy root only  |
| `previewReportDigest` | GET    | `/reports/schedules/:scheduleId/digest`   | yes      | the digest one recipient would get, over their grants; a schedule the caller can not list, or a non-recipient, is the same not_found (ACA-4050) |
| `analyticsOverview`   | GET    | `/reports/analytics/overview`             | yes      | dashboard KPIs + branch rows; money null without `reports.finance`; funnel needs `leads.manage` |
| `attendanceStats`     | GET    | `/reports/analytics/attendance`           | yes      | `reports.view`, or a coach (own teams from grants)                       |
| `financeStats`        | GET    | `/reports/analytics/finance`              | yes      | `reports.finance`; refunds from the `refund-changed` read model          |
| `enrollmentStats`     | GET    | `/reports/analytics/enrollment`           | yes      | `reports.view` + `leads.manage`                                          |
| `engagementStats`     | GET    | `/reports/analytics/engagement`           | yes      | `reports.view`; message response / read times, delivery by channel, announcement reads, app-active guardians — read from messaging, notifications, activity and people through `/internal/*/reports/*` (row 2.20) |
| `runDueDigests`       | POST   | `/internal/reports/digests/cron`          | internal | cron `reports-digests`, every 15 min                                     |
| `runDueDigestsAt`     | POST   | `/internal/reports/digests/run`           | internal | the same at a given instant (tests, catch-up)                            |
| `sync*` / `ingest*`   | POST   | `/internal/reports/...`                   | internal | read-model backfill + the owners' event payloads (no auth; tenant named) |

**Cron.** `reports-digests` (15 min): due schedules from the global `schedule_index`; each
recipient's permissions re-checked in iam at send time; one `report-digest-requested` v1 per
recipient (CSV only when they may export); `lastOutcome` / `nextRunAt` updated.

**Events.** Publishes `report-digest-requested` v1 (notification intent for the
`report-digest` e-mail) and `audit-recorded`. Subscribes to `attendance-submitted`,
`session-changed`, `invoice-changed`, `athlete-registered`, `enrollment-changed`,
`scope-changed`.

**Dashboard analytics** (`analytics.ts`, `AnalyticsApi`): `branchScopeId` / `teamId` are view
filters inside the caller's grants (outside → `not_found`). Invoices carry no paid date, so "paid"
uses the last collection; refunds come from commerce `refund-changed` (`rpt_refunds`, processed only); the card payment success
rate comes from commerce `payment-attempt-recorded` (`rpt_payment_attempts`, in scope through the invoice's athlete).

**Known gaps (owners' events):** `attendance-submitted` v1 has counts + unexcused absentees
only, so late / excused / RSVP need `syncRegister` (or a `marks` field in the event);
`session-changed` has no venue / home-away (`syncSession`); CRM leads have no event yet
(`syncLead`); staff names + e-mails come through `syncPerson`.
