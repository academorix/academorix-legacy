import { defineService } from "../../lib/kit/declaration";

/*
 * The declaration of the reports service: what tools/scripts/gen-service.mjs reads (it never runs this
 * file) to write encore.service.ts and the other boilerplate files, and, with one actions/<name>.action.ts or
 * queries/<name>.query.ts file per endpoint, api.ts. Literals only. Written by
 * tools/scripts/codemods/to-declaration.mjs; 1 of 42 endpoints are generated, 41 stay by hand.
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
    summary: `reports' part of tenant erasure (docs/policies/tenant-erasure.md): on \`due\`, hard-delete
every tenant-owned table — report definitions, run results and analytics snapshots are
operational / personal data. \`requested\` / \`cancelled\` change nothing. Idempotent: a
redelivery deletes zero rows.`,
  },
  resources: {
    topics: [
      { name: "report-digest-requested", export: "reportDigestRequested", file: "./events" },
      { name: "weekly-digest-requested", export: "weeklyDigestRequested", file: "./events" },
      { name: "reports-job-requested", export: "reportsJobRequested", file: "./events" },
    ],
  },
  order: ["reportSchedules"],
  handWritten: {
    endpoints: [
      // the handler is not `async (req) => guard(async () => { ... })` with an annotated request and `Promise<...>` response
      { export: "analyticsOverview", file: "./analytics" },
      // the handler is not `async (req) => guard(async () => { ... })` with an annotated request and `Promise<...>` response
      { export: "attendanceStats", file: "./analytics" },
      // the handler is not `async (req) => guard(async () => { ... })` with an annotated request and `Promise<...>` response
      { export: "financeStats", file: "./analytics" },
      // the handler is not `async (req) => guard(async () => { ... })` with an annotated request and `Promise<...>` response
      { export: "enrollmentStats", file: "./analytics" },
      // the permission is checked by a helper (authorize, requireX), so no single permission key can be declared
      { export: "reportCatalog", file: "./endpoints" },
      // the permission is checked by a helper (authorize, requireX), so no single permission key can be declared
      { export: "attendanceAnalytics", file: "./endpoints" },
      // the permission is checked by a helper (authorize, requireX), so no single permission key can be declared
      { export: "athleteAttendance", file: "./endpoints" },
      // a POST/PUT/PATCH/DELETE with no idempotency key and no audit: neither a query nor an action (a POST that is a read stays a POST)
      { export: "runReport", file: "./endpoints" },
      // more than one transaction or a different transaction helper (withScope, withGlobal, withSystem): 0 transactions
      { export: "exportReport", file: "./endpoints" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "runReportsJob", file: "./endpoints" },
      // the permission is checked by a helper (authorize, requireX), so no single permission key can be declared
      { export: "ownerSnapshot", file: "./endpoints" },
      // the permission is checked by a helper (authorize, requireX), so no single permission key can be declared
      { export: "savedReports", file: "./endpoints" },
      // the handler awaits the layout overview's capability flag before its permission checks (G5, ACA-1249)
      { export: "savedReportSummary", file: "./saved-summary" },
      // cache.ts is not the standard idempotency keyspace the generator writes, and a generated write needs it declared
      { export: "saveReport", file: "./endpoints" },
      // cache.ts is not the standard idempotency keyspace the generator writes, and a generated write needs it declared
      { export: "removeSavedReport", file: "./endpoints" },
      // the transaction is not `withTenant(await getOrm(), a, async (em) => ...)` (a different orm, a sync callback or a pattern)
      { export: "reportRecipients", file: "./endpoints" },
      // more than one transaction or a different transaction helper (withScope, withGlobal, withSystem): 3 transactions
      { export: "saveReportSchedule", file: "./endpoints" },
      // the permission is checked by a helper (authorize, requireX), so no single permission key can be declared
      { export: "previewReportDigest", file: "./endpoints" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "runDueDigestsAt", file: "./cron" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "runDueDigests", file: "./cron" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "demoCoverage", file: "./demo-data" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "purgeAll", file: "./demo-purge" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "purgeReviewTenant", file: "./demo-purge" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "purgeSample", file: "./demo-purge" },
      // the handler does not end in one `withTenant(...)` transaction (a read) or one `idempotent(...)` replay (a write)
      { export: "engagementStats", file: "./engagement" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "syncFxBackfill", file: "./internal" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "syncTeam", file: "./internal" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "syncAthlete", file: "./internal" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "syncSession", file: "./internal" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "syncRegister", file: "./internal" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "syncLead", file: "./internal" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "syncPerson", file: "./internal" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "syncSettings", file: "./internal" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "ingestInvoice", file: "./internal" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "ingestAttendance", file: "./internal" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "ingestEnrollment", file: "./internal" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "ingestSession", file: "./internal" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "academyRollupFigures", file: "./rollup" },
      // the permission is checked by a helper (authorize, requireX), so no single permission key can be declared
      { export: "termReviewAthletes", file: "./term-review" },
      // the handler ends in a helper call that opens its own transaction (read(a, ...), writeOp(...)) instead of one withTenant: build(...)
      { export: "termReview", file: "./term-review" },
      // more than one transaction or a different transaction helper (withScope, withGlobal, withSystem): 0 transactions
      { export: "exportTermReview", file: "./term-review" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "runWeeklyDigestsNow", file: "./weekly-digest" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "sweepReportsJobInputs", file: "./job-inputs" },
    ],
  },
});
