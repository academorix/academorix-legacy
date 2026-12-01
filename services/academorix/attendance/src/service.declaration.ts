import { defineService } from "../../../platform/service-kit/kit/declaration";

/*
 * The declaration of the attendance service: what packages/academorix/cli/src/core/scripts/gen/gen-service.script.mjs reads (it never
 * runs this file) to write encore.service.ts, db.ts, orm.ts, cache.ts, audit-publish.ts,
 * support-recorder.ts and erasure.ts. Literals only. Texts (summary) are copied character for
 * character from the source they replace.
 *
 * No endpoint is generated. Every one of the 29 `api(` exports stays hand-written, in the file it
 * is in today, and is listed under handWritten so a new undeclared endpoint fails `--check`. Why:
 * the register and credential writes use `durable()` (a row of the service's own database, taken
 * under an advisory lock and committed with the write; replays work for days), not the cache
 * `idempotent()` the wrapper writes; they read scheduling / people / settings BEFORE the key is
 * looked at and decide the permission from what scheduling answered (`access(a, session)`); and
 * they publish topics and audit lines after the commit only when the write was fresh. The eleven
 * tagged endpoints (`tags: ["safety-always"]`, `["safety-read"]`) stay where they are too:
 * `services/platform/service-kit/__tests__/read-only.test.ts` pins the file of each owner-reviewed tag.
 *
 * The topics stay in ./events (hand-written, their payload types beside them). The cache
 * keyspace of the gate tap debounce (`attendance/tap/...`) lives in ./tap-debounce, not in the
 * generated cache.ts.
 */
export const declaration = defineService({
  name: "attendance",
  summary: `attendance — one register per session: marks (present / late / absent / excused), draft →
submitted → confirmed (locked), optimistic locking, and durable idempotency so the mobile
offline queue can replay writes safely.`,
  middlewares: [
    "principalGuard",
    "readOnlyAuthExposed",
    "readOnlyAuthInternal",
    "readOnlyGuard",
    "impersonationGuard(supportRecorder)",
  ],
  database: {
    name: "attendance",
    migrations: "./migrations",
    entities: [
      "RegisterRow",
      "MarkRow",
      "IdempotencyRow",
      "AccessCredentialRow",
      "GateRow",
      "CheckinLogRow",
      "ImportBatchRow",
    ],
  },
  idempotency: { keyspace: "idempotencyStore", hours: 24 },
  audit: { recorders: ["recordAudit"] },
  erasure: {
    mode: "standard",
    summary: `attendance's part of tenant erasure (apps/academorix/docs/src/internal/policies/tenant-erasure.md): on \`due\`, hard-delete
every tenant-owned table — registers, marks, credentials and the tap log are operational /
personal data with no carve-out. \`requested\` / \`cancelled\` change nothing. Idempotent: a
redelivery deletes zero rows.`,
  },
  resources: {
    topics: [
      {
        name: "attendance-submitted",
        export: "attendanceSubmitted",
        file: "./infra/topics",
      },
      {
        name: "member-checked-in",
        export: "memberCheckedIn",
        file: "./infra/topics",
      },
      {
        name: "attendance-rejected",
        export: "attendanceRejected",
        file: "./infra/topics",
      },
      {
        name: "consecutive-absence-detected",
        export: "consecutiveAbsenceDetected",
        file: "./infra/topics",
      },
      {
        name: "attendance-recorded",
        export: "attendanceRecorded",
        file: "./infra/topics",
      },
      {
        name: "attendance-corrected",
        export: "attendanceCorrected",
        file: "./infra/topics",
      },
      {
        name: "attendance-history-imported",
        export: "attendanceHistoryImported",
        file: "./infra/topics",
      },
      {
        name: "attendance-history-undone",
        export: "attendanceHistoryUndone",
        file: "./infra/topics",
      },
      {
        name: "attendance-conflict-detected",
        export: "attendanceConflictDetected",
        file: "./infra/topics",
      },
    ],
  },
  endpoints: [],
  handWritten: {
    endpoints: [
      { export: "attendance", file: "./modules/attendance/actions/api.action" },
      { export: "myRegistersToday", file: "./modules/attendance/actions/api.action" },
      { export: "saveAttendance", file: "./modules/attendance/actions/api.action" },
      { export: "markAthlete", file: "./modules/attendance/actions/api.action" },
      { export: "rejectAttendance", file: "./modules/attendance/actions/api.action" },
      { export: "lockAttendance", file: "./modules/attendance/actions/api.action" },
      { export: "correctMark", file: "./modules/attendance/actions/api.action" },
      { export: "athleteAttendance", file: "./modules/attendance/actions/api.action" },
      { export: "myTrainingStreak", file: "./modules/attendance/actions/api.action" },
      { export: "registerSummaries", file: "./modules/attendance/actions/api.action" },
      { export: "checkedInCountsFor", file: "./modules/attendance/actions/checked-in.action" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "checkedInAthletesFor", file: "./modules/attendance/actions/checked-in.action" },
      { export: "athleteSeasonAttendance", file: "./modules/attendance/actions/season-attendance" },
      { export: "listCredentials", file: "./modules/attendance/actions/credentials.action" },
      { export: "issueCredential", file: "./modules/attendance/actions/credentials.action" },
      { export: "activateCredential", file: "./modules/attendance/actions/credentials.action" },
      { export: "reportCredentialLost", file: "./modules/attendance/actions/credentials.action" },
      { export: "revokeCredential", file: "./modules/attendance/actions/credentials.action" },
      { export: "replaceCredential", file: "./modules/attendance/actions/credentials.action" },
      { export: "listGates", file: "./modules/attendance/actions/credentials.action" },
      { export: "createGate", file: "./modules/attendance/actions/credentials.action" },
      { export: "checkIn", file: "./modules/attendance/actions/credentials.action" },
      {
        export: "importAttendanceHistory",
        file: "./modules/attendance/actions/history-import.action",
      },
      { export: "undoImportPreview", file: "./modules/attendance/actions/history-undo" },
      { export: "undoImport", file: "./modules/attendance/actions/history-undo" },
      { export: "undoMarksPreview", file: "./modules/attendance/actions/history-undo" },
      { export: "undoMarks", file: "./modules/attendance/actions/history-undo" },
      { export: "athletesMarkedSince", file: "./modules/attendance/actions/marked-since" },
      { export: "relayAttendanceOutbox", file: "./modules/attendance/actions/outbox.action" },
      { export: "missedSessions", file: "./modules/attendance/actions/missed.action" },
      { export: "demoCoverage", file: "./database/seeders/demo-data.seeder" },
      { export: "purgeAll", file: "./database/seeders/demo-purge.seeder" },
      { export: "purgeReviewTenant", file: "./database/seeders/demo-purge.seeder" },
      { export: "purgeSample", file: "./database/seeders/demo-purge.seeder" },
    ],
  },
});
