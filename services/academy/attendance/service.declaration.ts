import { defineService } from "../../lib/kit/declaration";

/*
 * The declaration of the attendance service: what tools/scripts/gen-service.mjs reads (it never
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
 * `services/lib/read-only.test.ts` pins the file of each owner-reviewed tag.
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
    summary: `attendance's part of tenant erasure (docs/policies/tenant-erasure.md): on \`due\`, hard-delete
every tenant-owned table — registers, marks, credentials and the tap log are operational /
personal data with no carve-out. \`requested\` / \`cancelled\` change nothing. Idempotent: a
redelivery deletes zero rows.`,
  },
  resources: {
    topics: [
      { name: "attendance-submitted", export: "attendanceSubmitted", file: "./events" },
      { name: "member-checked-in", export: "memberCheckedIn", file: "./events" },
      { name: "attendance-rejected", export: "attendanceRejected", file: "./events" },
      {
        name: "consecutive-absence-detected",
        export: "consecutiveAbsenceDetected",
        file: "./events",
      },
      { name: "attendance-recorded", export: "attendanceRecorded", file: "./events" },
      { name: "attendance-corrected", export: "attendanceCorrected", file: "./events" },
      {
        name: "attendance-history-imported",
        export: "attendanceHistoryImported",
        file: "./events",
      },
      {
        name: "attendance-history-undone",
        export: "attendanceHistoryUndone",
        file: "./events",
      },
      {
        name: "attendance-conflict-detected",
        export: "attendanceConflictDetected",
        file: "./events",
      },
    ],
  },
  endpoints: [],
  handWritten: {
    endpoints: [
      { export: "attendance", file: "./api" },
      { export: "myRegistersToday", file: "./api" },
      { export: "saveAttendance", file: "./api" },
      { export: "markAthlete", file: "./api" },
      { export: "rejectAttendance", file: "./api" },
      { export: "lockAttendance", file: "./api" },
      { export: "correctMark", file: "./api" },
      { export: "athleteAttendance", file: "./api" },
      { export: "myTrainingStreak", file: "./api" },
      { export: "registerSummaries", file: "./api" },
      { export: "checkedInCountsFor", file: "./checked-in" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "checkedInAthletesFor", file: "./checked-in" },
      { export: "athleteSeasonAttendance", file: "./season-attendance" },
      { export: "listCredentials", file: "./credentials" },
      { export: "issueCredential", file: "./credentials" },
      { export: "activateCredential", file: "./credentials" },
      { export: "reportCredentialLost", file: "./credentials" },
      { export: "revokeCredential", file: "./credentials" },
      { export: "replaceCredential", file: "./credentials" },
      { export: "listGates", file: "./credentials" },
      { export: "createGate", file: "./credentials" },
      { export: "checkIn", file: "./credentials" },
      { export: "importAttendanceHistory", file: "./history-import" },
      { export: "undoImportPreview", file: "./history-undo" },
      { export: "undoImport", file: "./history-undo" },
      { export: "undoMarksPreview", file: "./history-undo" },
      { export: "undoMarks", file: "./history-undo" },
      { export: "athletesMarkedSince", file: "./marked-since" },
      { export: "relayAttendanceOutbox", file: "./outbox" },
      { export: "missedSessions", file: "./missed" },
      { export: "demoCoverage", file: "./demo-data" },
      { export: "purgeAll", file: "./demo-purge" },
      { export: "purgeReviewTenant", file: "./demo-purge" },
      { export: "purgeSample", file: "./demo-purge" },
    ],
  },
});
