import { defineService } from "../../../platform/service-kit/kit/declaration";

/*
 * The declaration of the reports service: what packages/academorix/cli/src/core/scripts/gen/gen-service.script.mjs reads (it never runs this
 * file) to write encore.service.ts and the other boilerplate files, and, with one actions/<name>.action.ts or
 * queries/<name>.query.ts file per endpoint, api.ts. Literals only. This file is the source of
 * truth: edit it, then run `pnpm academorix gen service`; 1 of 42 endpoints are generated, 41 stay by hand.
 *
 * The endpoints in handWritten stay where they are, with the reason each could not be generated.
 */
export const declaration = defineService({
  name: "reports",
  summary: `reports — attendance analytics and the report catalog (revenue, arrears, retention, coach
utilisation, occupancy, enrollment funnel) over read models built from the owners' events,
CSV export (audited), saved reports, and scheduled e-mail digests (a cron that emits
\`report-digest-requested\` for the notifications service).`,
  middlewares: [
    "principalGuard",
    "readOnlyAuthExposed",
    "readOnlyAuthInternal",
    "readOnlyGuard",
    "impersonationGuard(supportRecorder)",
  ],
  database: {
    name: "reports",
    migrations: "./migrations",
    entities: [
      "RptTeamRow",
      "RptAthleteRow",
      "RptEnrollmentRow",
      "RptSessionRow",
      "RptMarkRow",
      "RptInvoiceRow",
      "RptCollectionRow",
      "RptRefundRow",
      "RptPaymentAttemptRow",
      "RptLeadRow",
      "RptPersonRow",
      "RptSettingsRow",
      "SavedReportRow",
      "ScheduleRow",
      "ScheduleIndexRow",
    ],
  },
  audit: { recorders: ["recordAudit", "recordSystemAudit"] },
  erasure: {
    mode: "standard",
    summary: `reports' part of tenant erasure (apps/academorix/docs/src/internal/policies/tenant-erasure.md): on \`due\`, hard-delete
every tenant-owned table — report definitions, run results and analytics snapshots are
operational / personal data. \`requested\` / \`cancelled\` change nothing. Idempotent: a
redelivery deletes zero rows.`,
  },
  resources: {
    topics: [
      { name: "report-digest-requested", export: "reportDigestRequested", file: "./infra/topics" },
      { name: "weekly-digest-requested", export: "weeklyDigestRequested", file: "./infra/topics" },
      { name: "reports-job-requested", export: "reportsJobRequested", file: "./infra/topics" },
    ],
  },
  order: ["reportSchedules"],
  handWritten: {
    endpoints: [
      // the handler is not `async (req) => guard(async () => { ... })` with an annotated request and `Promise<...>` response
      { export: "analyticsOverview", file: "./modules/analytics/actions/analytics.action" },
      // the handler is not `async (req) => guard(async () => { ... })` with an annotated request and `Promise<...>` response
      { export: "attendanceStats", file: "./modules/analytics/actions/analytics.action" },
      // the handler is not `async (req) => guard(async () => { ... })` with an annotated request and `Promise<...>` response
      { export: "financeStats", file: "./modules/analytics/actions/analytics.action" },
      // the handler is not `async (req) => guard(async () => { ... })` with an annotated request and `Promise<...>` response
      { export: "enrollmentStats", file: "./modules/analytics/actions/analytics.action" },
      // the permission is checked by a helper (authorize, requireX), so no single permission key can be declared
      { export: "reportCatalog", file: "./modules/digests/actions/endpoints.action" },
      // the permission is checked by a helper (authorize, requireX), so no single permission key can be declared
      { export: "attendanceAnalytics", file: "./modules/digests/actions/endpoints.action" },
      // the permission is checked by a helper (authorize, requireX), so no single permission key can be declared
      { export: "athleteAttendance", file: "./modules/digests/actions/endpoints.action" },
      // a POST/PUT/PATCH/DELETE with no idempotency key and no audit: neither a query nor an action (a POST that is a read stays a POST)
      { export: "runReport", file: "./modules/digests/actions/endpoints.action" },
      // more than one transaction or a different transaction helper (withScope, withGlobal, withSystem): 0 transactions
      { export: "exportReport", file: "./modules/digests/actions/endpoints.action" },
      // the permission is checked by a helper (needExport), and the reason step reads a flag first (ACA-3228)
      { export: "recordReportPrint", file: "./modules/digests/actions/endpoints.action" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "runReportsJob", file: "./modules/digests/actions/endpoints.action" },
      // the permission is checked by a helper (authorize, requireX), so no single permission key can be declared
      { export: "ownerSnapshot", file: "./modules/digests/actions/endpoints.action" },
      // the permission is checked by a helper (authorize, requireX), so no single permission key can be declared
      { export: "savedReports", file: "./modules/digests/actions/endpoints.action" },
      // the handler awaits the layout overview's capability flag before its permission checks (G5, ACA-1249)
      { export: "savedReportSummary", file: "./modules/digests/actions/saved-summary" },
      // cache.ts is not the standard idempotency keyspace the generator writes, and a generated write needs it declared
      { export: "saveReport", file: "./modules/digests/actions/endpoints.action" },
      // cache.ts is not the standard idempotency keyspace the generator writes, and a generated write needs it declared
      { export: "removeSavedReport", file: "./modules/digests/actions/endpoints.action" },
      // the transaction is not `withTenant(await getOrm(), a, async (em) => ...)` (a different orm, a sync callback or a pattern)
      { export: "reportRecipients", file: "./modules/digests/actions/endpoints.action" },
      // more than one transaction or a different transaction helper (withScope, withGlobal, withSystem): 3 transactions
      { export: "saveReportSchedule", file: "./modules/digests/actions/endpoints.action" },
      // the permission is checked by a helper (authorize, requireX), so no single permission key can be declared
      { export: "previewReportDigest", file: "./modules/digests/actions/endpoints.action" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "runDueDigestsAt", file: "./modules/digests/actions/cron.action" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "runDueDigests", file: "./modules/digests/actions/cron.action" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "demoCoverage", file: "./database/seeders/demo-data.seeder" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "purgeAll", file: "./database/seeders/demo-purge.seeder" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "purgeReviewTenant", file: "./database/seeders/demo-purge.seeder" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "purgeSample", file: "./database/seeders/demo-purge.seeder" },
      // the handler does not end in one `withTenant(...)` transaction (a read) or one `idempotent(...)` replay (a write)
      { export: "engagementStats", file: "./modules/analytics/actions/engagement.action" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "syncFxBackfill", file: "./modules/read_models/actions/internal.action" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "syncTeam", file: "./modules/read_models/actions/internal.action" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "syncAthlete", file: "./modules/read_models/actions/internal.action" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "syncSession", file: "./modules/read_models/actions/internal.action" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "syncRegister", file: "./modules/read_models/actions/internal.action" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "syncLead", file: "./modules/read_models/actions/internal.action" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "syncPerson", file: "./modules/read_models/actions/internal.action" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "syncSettings", file: "./modules/read_models/actions/internal.action" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "ingestInvoice", file: "./modules/read_models/actions/internal.action" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "ingestAttendance", file: "./modules/read_models/actions/internal.action" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "ingestEnrollment", file: "./modules/read_models/actions/internal.action" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "ingestSession", file: "./modules/read_models/actions/internal.action" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "academyRollupFigures", file: "./modules/analytics/actions/rollup.action" },
      // the permission is checked by a helper (authorize, requireX), so no single permission key can be declared
      { export: "termReviewAthletes", file: "./modules/term_review/actions/term-review.action" },
      // the handler ends in a helper call that opens its own transaction (read(a, ...), writeOp(...)) instead of one withTenant: build(...)
      { export: "termReview", file: "./modules/term_review/actions/term-review.action" },
      // more than one transaction or a different transaction helper (withScope, withGlobal, withSystem): 0 transactions
      { export: "exportTermReview", file: "./modules/term_review/actions/term-review.action" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "runWeeklyDigestsNow", file: "./modules/digests/actions/weekly-digest.action" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "sweepReportsJobInputs", file: "./modules/digests/actions/job-inputs.action" },
    ],
  },
});
