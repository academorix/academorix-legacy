import {
  ATHLETE_REPORTS,
  checkReportExportReason,
  checkReportSchedule,
  describeSchedule,
  isReportKey,
  nextReportRun,
  overReportRowLimit,
  REPORT_EXPORT_NOTE_MAX,
  REPORT_VIEW_PAGE_RATE,
  REPORTS,
  reportDefinition,
  reportNamesPeople,
  sport,
  type QueuedJob,
  type ReportExportReasonKind,
  type ReportKey,
} from "@academorix/domain";
import { newPublicId, withTenant } from "@academorix/db";
import { resolvePermissions, type AcademorixPermission } from "@academorix/iam";
import { api, type Header, type Query } from "encore.dev/api";
import { Subscription } from "encore.dev/pubsub";
import { iam, identity, reports } from "~encore/clients";

import { consoleRoleOf, type AuditInput } from "#lib/audit";
import type { AuthData } from "#lib/auth-data";
import {
  academyRootOf,
  can,
  ownNodeOf,
  scopeWithinGrants,
  tenantCaller,
  toIamGrants,
} from "#lib/authz";
import { envConfig } from "#lib/env-config";
import { coded, guard } from "#lib/errors";
import { idempotencyActor, idempotent } from "#lib/idempotency";
import {
  contentKey,
  queueJob,
  resumeQueuedJob,
  runQueuedJob,
  storeExportFile,
  type JobOutcome,
  type JobProgress,
} from "#lib/queued-jobs";
import { backgroundJobResume } from "../../../../../../platform/notifications/src/infra/topics";
import { exportFiles, jobs } from "../../reports/functions/job-ports.function";
import { coversPath } from "#lib/relations";
import { requireEnrolledSecondFactor, requireFresh } from "#lib/step-up";
import {
  digestMayAttachCsv,
  exportGuardOn,
  refuseCsvScheduleNamingPeople,
  stopPastRowLimit,
  tooManyRows,
} from "../../reports/functions/export-guard-flag.function";
import { recordAudit } from "../../reports/functions/audit-publish.function";
import { pathsHolding } from "../../reports/functions/report-reach.function";
import {
  cursorOffset,
  viewPage,
  type ViewPage,
} from "../../reports/functions/view-paging.function";
import { hit, rateLimitNow, type RateLimitRule } from "#lib/rate-limit";
import { idempotencyStore, reportViewPages } from "../../../infra/cache";
import { jobInputs } from "./job-inputs.action";
import { reportsJobRequested } from "../../../infra/topics";
import {
  attendanceAnalytics as analytics,
  athleteAttendance as athleteReport,
  cellText,
  cleanFilters,
  exportOf,
  loadStore,
  ownerSnapshot as snapshot,
  runReport as run,
  scopeLabel,
  type Store,
} from "../../reports/services/engine.service";
import {
  RptPersonRow,
  SavedReportRow,
  ScheduleIndexRow,
  ScheduleRow,
  type SavedReportRec,
  type ScheduleRec,
} from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import type {
  AthleteAttendanceWire,
  AttendanceAnalyticsWire,
  OwnerSnapshotWire,
  ReportCatalogWire,
  ReportDigestWire,
  ReportFiltersWire,
  ReportExportReasonWire,
  ReportPrintWire,
  ReportRecipientWire,
  ReportRunWire,
  ReportScheduleViewWire,
  SavedReportViewWire,
} from "../../reports/functions/wire.function";
import type { ActionContext } from "#lib/kit/action";
import { readStoredAuthData } from "#lib/stored-auth-data";
import { gate } from "../../reports/functions/gate.function";
import { callerName } from "./caller-name";
import {
  digestBranchWord,
  digestCarriesCsv,
  digestCovers,
} from "../functions/digest-scope.function";

/*
 * Reports & analytics. `reports.view` for every report; revenue + arrears also need
 * `reports.finance`; CSV export and schedules need `reports.export` (exports audited). A
 * caller's reports cover the teams under their grants — a branch manager sees their branch.
 */

export type Caller = AuthData & { tenantID: string };
type Em = Parameters<Parameters<typeof withTenant>[2]>[0];
/**
 * The console origin report emails link to: this environment's own console (ADR 0014 §1 host
 * map, env-config `consoleUrl`), so a staging digest never points at production.
 */
export const CONSOLE = envConfig().consoleUrl;

export const rootOf = (a: Caller) =>
  [...a.grantedPaths].sort((x, y) => x.split(".").length - y.split(".").length)[0] ?? "";

/**
 * The node a report is run on (ACA-2649): the caller's active scope (the header switcher) when it
 * lies inside their grants, else their own grant that carries `permission` (the widest first).
 * Report permissions are checked there, never on a null node, so a grant on one branch never
 * decides a report run, export or schedule for the whole academy.
 */
export function reportNode(a: Caller, permission: AcademorixPermission): string {
  return scopeWithinGrants(a, a.activeScopePath) ?? ownNodeOf(a, permission);
}

/** Someone else's saved report or schedule is the academy's to change: on the academy root. */
export const editsOthersReports = (a: Caller) => can(a, "structure.edit", academyRootOf(a));

export function needView(a: Caller) {
  if (!can(a, "reports.view", reportNode(a, "reports.view")))
    throw coded.permissionDenied(
      "reports_your_role_cannot_see_reports",
      "Your role can't see reports",
    );
}

function needReport(a: Caller, key: string) {
  needView(a);
  if (!isReportKey(key)) throw coded.invalidArgument("reports_unknown_report", "Unknown report");
  if (
    reportDefinition(key as ReportKey).financeSensitive &&
    !can(a, "reports.finance", reportNode(a, "reports.finance"))
  )
    throw coded.permissionDenied(
      "reports_finance_reports_are_for_owners_admins",
      "Finance reports are for owners, admins and finance",
    );
}

/** Whoever a report runs for: their grants (as iam reads them) and the paths they hold. */
export type ReportReader = Parameters<typeof toIamGrants>[0] & Pick<AuthData, "grantedPaths">;

/**
 * The paths a report covers for `a` (ACA-4047): only the granted paths where `reports.view` holds
 * (plus `also`, e.g. `reports.finance` for money figures), never every granted path. A member
 * with reports.view on one branch and only another role on a second branch gets no rows of the
 * second branch. From the grants only, never from a client's scope choice.
 */
export function reportReach(
  a: ReportReader,
  also: readonly AcademorixPermission[] = [],
): { grantedPaths: string[] } {
  return {
    grantedPaths: pathsHolding(toIamGrants(a), a.grantedPaths, ["reports.view", ...also]),
  };
}

/** The read models a report run sees: the teams under the caller's `reportReach` only. */
export async function storeFor(em: Em, a: ReportReader): Promise<Store> {
  const reach = reportReach(a);
  return loadStore(em, (path) => coversPath(reach, path));
}

/** Keep the caller in the staff directory (names for saved reports / schedules). */
async function rememberCaller(em: Em, a: Caller) {
  const row = await em.findOne(RptPersonRow, { userId: a.userID as never });
  if (row?.erasedAt) return; // an erased member stays masked (ACA-2104)
  if (row) {
    row.name = await callerName(a);
    row.updatedAt = new Date();
  } else
    em.create(RptPersonRow, {
      userId: a.userID as never,
      tenantId: a.tenantID as never,
      name: await callerName(a),
      email: "",
      updatedAt: new Date(),
    });
}

// --- catalog + reports ----------------------------------------------------------------------------

export const reportCatalog = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/reports/catalog" },
  async (): Promise<ReportCatalogWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("reports", a.tenantID);
      needView(a);
      const fin = can(a, "reports.finance", null);
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        const s = await storeFor(em, a);
        const active = [...s.teams.values()].filter((t) => t.status === "active");
        const branches = new Map(active.map((t) => [t.branchScopeId, t.branchName]));
        const coaches = new Map(
          active.flatMap((t) => t.coaches.map((c) => [c.id, c.name] as const)),
        );
        return {
          reports: REPORTS.map((r) => ({
            ...r,
            available: !r.financeSensitive || fin,
            reason:
              r.financeSensitive && !fin
                ? "Finance reports are for owners, admins and finance"
                : null,
          })),
          // Per-athlete reports (the term review): opened for one athlete, never saved or scheduled.
          athleteReports: ATHLETE_REPORTS.map((r) => ({ ...r })),
          can: {
            export: can(a, "reports.export", null),
            finance: fin,
            schedule: can(a, "reports.export", null),
          },
          options: {
            branches: [...branches].map(([id, label]) => ({ id, label })),
            sports: [...new Set(active.map((t) => t.sportKey))].map((k) => ({
              id: k,
              label: sport(k).name,
            })),
            teams: active.map((t) => ({
              id: t.id,
              label: t.name,
              branchScopeId: t.branchScopeId,
              sportKey: t.sportKey,
            })),
            coaches: [...coaches].map(([id, label]) => ({ id, label })),
          },
          timeZone: s.timeZone,
          currency: s.currency,
        };
      });
    }),
);

interface AnalyticsQuery {
  period: Query<"period">;
  from?: Query<"from">;
  to?: Query<"to">;
  branchScopeId?: Query<"branchScopeId">;
  sportKey?: Query<"sportKey">;
  teamId?: Query<"teamId">;
  groupBy: Query<"groupBy">;
  coachStaffId?: Query<"coachStaffId">;
}

interface AthleteAttendanceQuery {
  athleteId: string;
  period: Query<"period">;
  from?: Query<"from">;
  to?: Query<"to">;
  branchScopeId?: Query<"branchScopeId">;
  sportKey?: Query<"sportKey">;
  teamId?: Query<"teamId">;
}

const filtersOf = (q: AthleteAttendanceQuery | AnalyticsQuery): ReportFiltersWire => ({
  period: q.period,
  ...(q.from ? { from: q.from } : {}),
  ...(q.to ? { to: q.to } : {}),
  branchScopeId: q.branchScopeId ?? null,
  sportKey: q.sportKey ?? null,
  teamId: q.teamId ?? null,
});

export const attendanceAnalytics = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/reports/attendance" },
  async (q: AnalyticsQuery): Promise<AttendanceAnalyticsWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("attendanceAnalytics", a.tenantID);
      needView(a);
      const orm = await getOrm();
      const out = await withTenant(orm, a, async (em) => {
        const s = await storeFor(em, a);
        return analytics(
          s,
          cleanFilters(s, filtersOf(q)),
          q.groupBy,
          q.coachStaffId ?? null,
          new Date(),
        );
      });
      await stopPastRowLimit(out.table.rows.length);
      return out;
    }),
);

export const athleteAttendance = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/reports/athletes/:athleteId/attendance",
  },
  async (q: AthleteAttendanceQuery): Promise<AthleteAttendanceWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("attendanceAnalytics", a.tenantID);
      needView(a);
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        const s = await storeFor(em, a);
        return athleteReport(s, q.athleteId, cleanFilters(s, filtersOf(q)), new Date());
      });
    }),
);

interface RunReportRequest {
  key: string;
  filters: ReportFiltersWire;
  groupBy?: string;
}

/**
 * An on-screen run: the report, and which page of the rows that name people (ACA-3966). Written
 * out (an Encore request type), the run's own fields as `RunReportRequest` has them.
 */
interface ViewReportRequest {
  key: string;
  filters: ReportFiltersWire;
  groupBy?: string;
  /** The last run's `page.nextCursor` or `page.previousCursor`; none for the first page. */
  cursor?: string;
}

/**
 * ACA-3966: the on-screen runs that return a page of person-naming rows a member may make, per
 * member and academy (`REPORT_VIEW_PAGE_RATE`, a sliding window). Exported for tests.
 */
export const REPORT_VIEW_PAGE_LIMIT: RateLimitRule = {
  bucket: "report-view-pages",
  max: REPORT_VIEW_PAGE_RATE.max,
  windowMs: REPORT_VIEW_PAGE_RATE.windowMinutes * 60_000,
  sliding: true,
};

/**
 * One page of person-naming rows counted against the member (ACA-3966). Fails closed: while the
 * cache can't count, the page is refused rather than served unmetered.
 */
async function countViewPage(a: Caller): Promise<void> {
  await hit(
    reportViewPages,
    REPORT_VIEW_PAGE_LIMIT,
    `${a.tenantID}:${a.userID}`,
    rateLimitNow(),
    true,
  );
}

/**
 * ACA-3966: every on-screen run that returns rows naming people is audited as `report.viewed`:
 * who (the actor), which report and range, the filters (ids), and how many rows came back. Never a
 * row's values.
 */
async function auditView(a: Caller, view: ViewPage, total: number, groupBy: string | undefined) {
  const r = view.run;
  await recordAudit(a, a.tenantID, {
    action: "report.viewed",
    scopePath: rootOf(a),
    target: { type: "report", id: `${r.key}:${r.range.from}:${r.range.to}`, label: r.title },
    changes: [
      { field: "filters", after: r.filters, class: "internal" },
      { field: "groupBy", after: groupBy ?? null, class: "internal" },
      { field: "rows", after: view.personRows, class: "internal" },
      { field: "riskRows", after: view.riskRows, class: "internal" },
      { field: "totalRows", after: total, class: "internal" },
      { field: "offset", after: r.page?.offset ?? 0, class: "internal" },
    ],
  });
}

/**
 * Run a report on screen (`reports.view`). ACA-3966: rows that name people (arrears payers, coaches,
 * attendance by athlete or coach) come at most 200 a page (`cursor` picks the page), each such page
 * is counted per member (`REPORT_VIEW_PAGE_LIMIT`, then `rate_limited`), and every run that returns
 * person rows (a page, or attendance's drop-out risk list) is audited as `report.viewed` with the
 * row counts only. The paging and its count follow `reports.exportGuard` (on unless a stored OFF);
 * the audit is always written.
 */
export const runReport = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/reports/run" },
  async (req: ViewReportRequest): Promise<ReportRunWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("reports", a.tenantID);
      needReport(a, req.key);
      const offset = cursorOffset(req.cursor);
      if (offset === null)
        throw coded.invalidArgument(
          "reports_page_cursor_unknown",
          "That page of the report is gone: open the report again",
        );
      const orm = await getOrm();
      const out = await withTenant(orm, a, async (em) =>
        run(
          await storeFor(em, a),
          { key: req.key, filters: req.filters, groupBy: req.groupBy },
          new Date(),
        ),
      );
      await stopPastRowLimit(out.table.rows.length);
      const paged = viewPage(out, offset);
      if (!paged.names && !paged.riskRows) return paged.run;
      // Fail closed (exportGuardOn): only a stored OFF serves the whole table again.
      const view = paged.paged && !(await exportGuardOn()) ? viewPage(out, 0, false) : paged;
      if (view.paged) await countViewPage(a);
      await auditView(a, view, out.table.rows.length, req.groupBy);
      return view.run;
    }),
);

/** A reason the export guard checked: its kind and the words the audit record keeps. */
export interface CheckedReason {
  kind: ReportExportReasonKind;
  text: string;
}

/** The minutes a passkey or app code counts for an export that names people. */
const EXPORT_STEP_UP_MINUTES = 10;

function reasonOrRefuse(reason: ReportExportReasonWire | undefined): CheckedReason {
  const c = checkReportExportReason(reason);
  if (c.ok) return { kind: c.kind, text: c.text };
  switch (c.problem) {
    case "missing":
      throw coded.invalidArgument(
        "reports_export_reason_required",
        "This file names people: say why you need it",
      );
    case "unknown_kind":
      throw coded.invalidArgument(
        "reports_export_reason_unknown",
        "Choose one of the listed reasons",
      );
    case "note_needed":
      throw coded.invalidArgument(
        "reports_export_reason_needs_words",
        "Say in a few words why you need it",
      );
    case "note_too_long":
      throw coded.invalidArgument(
        "reports_export_reason_too_long",
        `Keep the reason under ${REPORT_EXPORT_NOTE_MAX} characters`,
      );
  }
}

/** A reason the member gave although none was asked (kept when it is a valid one). */
function givenReason(reason: ReportExportReasonWire | undefined): CheckedReason | null {
  const c = reason ? checkReportExportReason(reason) : null;
  return c?.ok ? { kind: c.kind, text: c.text } : null;
}

/**
 * ACA-3228 (flag `reports.exportGuard`), before an export is queued: a run past the stop refuses;
 * one whose rows name people (arrears, coach utilisation, attendance by athlete or coach) needs a
 * reason and a passkey or app code proved in the last 10 minutes (never the emailed code, never
 * inside an Impersonation Session). The rows are the server's own run of the same report and
 * filters, never a client's word. Answers the reason the audit record keeps (null: none).
 * Flag off (or for a run that names nobody): today's export, and a valid reason given is kept.
 * A print is judged the same way: the attendance analytics page's drop-out risk list (named in
 * every grouping) is not printed while the flag is on, so its print by team names nobody.
 */
async function guardExport(a: Caller, req: ExportReportRequest): Promise<CheckedReason | null> {
  if (!(await exportGuardOn())) return givenReason(req.reason);
  const rows = await withTenant(
    await getOrm(),
    a,
    async (em) => run(await storeFor(em, a), req, new Date()).table.rows.length,
  );
  if (overReportRowLimit(rows)) throw tooManyRows(rows);
  if (!(isReportKey(req.key) && reportNamesPeople(req.key, req.groupBy)))
    return givenReason(req.reason);
  return reasonAndStepUp(a, req.reason);
}

/** The reason step itself: a checked reason, then a passkey or app code proved in 10 minutes. */
async function reasonAndStepUp(
  a: Caller,
  reason: ReportExportReasonWire | undefined,
): Promise<CheckedReason> {
  const checked = reasonOrRefuse(reason);
  await requireFresh(a, "strong", {
    windowMinutes: EXPORT_STEP_UP_MINUTES,
    enrolled: () => identity.secondFactorEnrolled(),
  });
  return checked;
}

/**
 * ACA-3228 (flag `reports.exportGuard`) for an output that always names a person: the term
 * review's CSV and its PDF copy (one athlete by name, with their goals and coach notes). While the
 * flag is on it needs a reason and a fresh passkey or app code, like an export whose rows name
 * people; off, a valid reason given is kept. Answers the reason the audit record keeps (null: none).
 */
export async function guardNamedOutput(
  a: Caller,
  reason: ReportExportReasonWire | undefined,
): Promise<CheckedReason | null> {
  if (!(await exportGuardOn())) return givenReason(reason);
  return reasonAndStepUp(a, reason);
}

/** An export request: the run, and why the member needs the file when its rows name people. */
type ExportReportRequest = RunReportRequest & { reason?: ReportExportReasonWire };

/** The audit line of a kept reason's kind (its words ride as the record's `reason`). */
export function reasonChanges(
  reason: CheckedReason | undefined,
): NonNullable<AuditInput["changes"]> {
  return reason ? [{ field: "reasonKind", after: reason.kind, class: "internal" }] : [];
}

/** A queued export's stored input (written by `exportReport` only). */
type ExportJobInput = RunReportRequest & { idempotencyKey: string; reason?: CheckedReason };

function needExport(a: Caller, key: string) {
  needReport(a, key);
  if (!can(a, "reports.export", reportNode(a, "reports.export")))
    throw coded.permissionDenied(
      "reports_your_role_cannot_export_reports",
      "Your role can't export reports",
    );
}

/**
 * CSV (RFC 4180, formulas neutralised). `reports.export`; audited as `report.exported`.
 * Row 20.14: the export is a background job — the request answers the job at once; the worker
 * below builds the file as the same member, stores it (platform/files, theirs alone, one day)
 * and finishes the job with it. The notification centre shows it running, then the download.
 * ACA-3228 (flag `reports.exportGuard`): rows that name people need `reason` (kept on the audit
 * record) and a fresh passkey or app code; past 10,000 rows the export refuses.
 */
export const exportReport = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/reports/export" },
  async (
    req: ExportReportRequest & { idempotencyKey: Header<"Idempotency-Key"> },
  ): Promise<QueuedJob> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("reports", a.tenantID);
      needExport(a, req.key);
      // Row 20.7: an export needs a passkey or two-step verification on the account.
      await requireEnrolledSecondFactor(a, () => identity.secondFactorEnrolled());
      const reason = await guardExport(a, req);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "exportReport",
          key: req.idempotencyKey,
        },
        async () => ({
          jobId: await queueJob({
            jobs,
            store: jobInputs,
            actor: a,
            kind: "export",
            label: `${reportDefinition(req.key as ReportKey).title} export`,
            total: null,
            link: null,
            service: "reports",
            // V3: the same report and filters for the same member is one job at a time.
            dedupeKey: `exportReport:${contentKey(a.userID, req.key, req.filters, req.groupBy)}`,
            op: "exportReport",
            input: {
              key: req.key,
              filters: req.filters,
              groupBy: req.groupBy,
              idempotencyKey: req.idempotencyKey,
              ...(reason ? { reason } : {}),
            } satisfies ExportJobInput,
            publish: (m) => reportsJobRequested.publish(m),
          }),
        }),
      );
    }),
);

/**
 * Print / save as PDF of a report (ACA-3228): the browser prints the page, so the console records
 * the print here first and opens the print window only on success. `reports.export`, like the CSV;
 * the same guard (flag `reports.exportGuard`): past 10,000 rows it refuses, and a page whose rows
 * name people needs a reason and a passkey or app code proved in the last 10 minutes. Audited as
 * `report.exported` with format `print`, the rows and the reason (owners and admins read it in the
 * export history). The rows are the server's own run of the same report and filters.
 */
export const recordReportPrint = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/reports/print" },
  async (
    req: ExportReportRequest & { idempotencyKey: Header<"Idempotency-Key"> },
  ): Promise<ReportPrintWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("reports", a.tenantID);
      needExport(a, req.key);
      const reason = await guardExport(a, req);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "recordReportPrint",
          key: req.idempotencyKey,
        },
        async () => {
          const r = await withTenant(await getOrm(), a, async (em) =>
            run(await storeFor(em, a), req, new Date()),
          );
          const rows = r.table.rows.length;
          await recordAudit(a, a.tenantID, {
            action: "report.exported",
            scopePath: rootOf(a),
            target: {
              type: "report",
              id: `${r.key}:${r.range.from}:${r.range.to}`,
              label: r.title,
            },
            changes: [
              { field: "format", after: "print", class: "internal" },
              { field: "filters", after: r.filters, class: "internal" },
              { field: "rows", after: rows, class: "internal" },
              ...reasonChanges(reason ?? undefined),
            ],
            reason: reason?.text ?? null,
            idempotencyKey: req.idempotencyKey,
          });
          return { rows };
        },
      );
    }),
);

/** The background run of a queued report export, as the member who started it. */
async function runReportExport(
  a: Caller,
  jobId: string,
  input: ExportJobInput,
  progress: JobProgress,
): Promise<JobOutcome> {
  // Checked again: the member's role may have changed since the request.
  needExport(a, input.key);
  const { r, out } = await withTenant(await getOrm(), a, async (em) => {
    const s = await storeFor(em, a);
    const report = run(s, input, new Date());
    return { r: report, out: exportOf(s, report) };
  });
  // ACA-3228: the data may have grown since the request, and a job queued before the guard (or a
  // stored input without its reason) never writes a file that names people unasked.
  if (await exportGuardOn()) {
    if (overReportRowLimit(out.rows)) throw tooManyRows(out.rows);
    if (
      isReportKey(input.key) &&
      reportNamesPeople(input.key, input.groupBy) &&
      !input.reason?.text
    )
      throw coded.invalidArgument(
        "reports_export_reason_required",
        "This file names people: say why you need it",
      );
  }
  // V2: a resumed export finishes with the file an earlier attempt already stored.
  const fileId = await storeExportFile(
    exportFiles,
    jobId,
    { filename: out.filename, contentType: "text/csv", content: out.csv },
    progress,
  );
  await recordAudit(a, a.tenantID, {
    action: "report.exported",
    scopePath: rootOf(a),
    target: {
      type: "report",
      id: `${r.key}:${r.range.from}:${r.range.to}`,
      label: r.title,
    },
    changes: [
      { field: "filters", after: r.filters, class: "internal" },
      { field: "rows", after: out.rows, class: "internal" },
      ...reasonChanges(input.reason),
    ],
    // ACA-3228: why the member needed a file that names people (owners and admins read it in the
    // export history); null for totals.
    reason: input.reason?.text ?? null,
    idempotencyKey: input.idempotencyKey,
  });
  return { fileId };
}

/** Run one queued reports job as its starter. Internal: only reports' own worker calls it. */
export const runReportsJob = api(
  { expose: false, auth: true, method: "POST", path: "/internal/reports/jobs/run" },
  async (req: { jobId: string; attempt?: number }): Promise<void> =>
    guard(async () => {
      const a = tenantCaller();
      await runQueuedJob({
        jobs,
        store: jobInputs,
        actor: a,
        jobId: req.jobId,
        attempt: req.attempt,
        handlers: {
          exportReport: (body, progress) =>
            runReportExport(a, req.jobId, JSON.parse(body), progress),
        },
      });
    }),
);

export const _jobWorker = new Subscription(reportsJobRequested, "reports-jobs", {
  handler: async (msg) => {
    await reports.runReportsJob({ jobId: msg.jobId }, { authData: readStoredAuthData(msg.actor) });
  },
  // Never retried blindly: a redelivery finds the attempt already leased and returns; a lost
  // worker is resumed below (V2).
  ackDeadline: "10m",
  retryPolicy: { maxRetries: 0 },
});

/** V2: the next attempt of one of reports' jobs (a resume or a member's retry). */
export const _jobResume = new Subscription(backgroundJobResume, "reports-job-resume", {
  handler: (msg) =>
    resumeQueuedJob({
      service: "reports",
      store: jobInputs,
      msg,
      run: (actor, req) => reports.runReportsJob(req, { authData: actor }),
    }),
  ackDeadline: "10m",
  retryPolicy: { maxRetries: 0 },
});

export const ownerSnapshot = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/reports/snapshot" },
  async (): Promise<OwnerSnapshotWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("reports", a.tenantID);
      needView(a);
      const orm = await getOrm();
      return withTenant(orm, a, async (em) =>
        snapshot(await storeFor(em, a), can(a, "reports.finance", null), new Date()),
      );
    }),
);

// --- saved reports -------------------------------------------------------------------------------------

export const canSeeSaved = (a: AuthData, x: SavedReportRec) =>
  (x.ownerUserId === a.userID || x.shared) &&
  (!reportDefinition(x.reportKey as ReportKey).financeSensitive || can(a, "reports.finance", null));

async function savedOr404(em: Em, a: AuthData, id: string) {
  const x = await em.findOne(SavedReportRow, { id: id as never });
  if (!x || !canSeeSaved(a, x))
    throw coded.notFound("reports_saved_report_not_found", "saved report not found");
  return x;
}

async function savedView(em: Em, a: AuthData, x: SavedReportRec): Promise<SavedReportViewWire> {
  return {
    id: x.id,
    name: x.name,
    key: x.reportKey,
    filters: x.filters as unknown as ReportFiltersWire,
    ...(x.groupBy ? { groupBy: x.groupBy } : {}),
    ownerUserId: x.ownerUserId,
    shared: x.shared,
    createdAt: x.createdAt.toISOString(),
    ownerName: x.ownerName,
    mine: x.ownerUserId === a.userID,
    schedules: await em.count(ScheduleRow, { savedReportId: x.id as never }),
  };
}

export const savedReports = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/reports/saved" },
  async (): Promise<{ reports: SavedReportViewWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("reports", a.tenantID);
      needView(a);
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        const rows = (await em.find(SavedReportRow, {}, { orderBy: { createdAt: "desc" } })).filter(
          (x) => canSeeSaved(a, x),
        );
        const out: SavedReportViewWire[] = [];
        for (const x of rows) out.push(await savedView(em, a, x));
        return { reports: out };
      });
    }),
);

interface SaveReportRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  id?: string;
  name: string;
  key: string;
  filters: ReportFiltersWire;
  groupBy?: string;
  shared: boolean;
}

export const saveReport = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/reports/saved" },
  async (req: SaveReportRequest): Promise<SavedReportViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("reports", a.tenantID);
      needReport(a, req.key);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "saveReport",
          key: req.idempotencyKey,
        },
        async () => {
          const name = req.name.trim();
          if (!name)
            throw coded.invalidArgument("reports_give_report_name", "Give the report a name");
          if (name.length > 80)
            throw coded.invalidArgument(
              "reports_keep_name_under_80_characters",
              "Keep the name under 80 characters",
            );
          const orm = await getOrm();
          const view = await withTenant(orm, a, async (em) => {
            cleanFilters(await storeFor(em, a), req.filters);
            await rememberCaller(em, a);
            let x: SavedReportRec;
            if (req.id) {
              x = await savedOr404(em, a, req.id);
              if (x.ownerUserId !== a.userID && !editsOthersReports(a))
                throw coded.permissionDenied(
                  "reports_only_person_who_saved_it_can",
                  "Only the person who saved it can change it",
                );
              Object.assign(x, {
                name,
                reportKey: req.key,
                filters: req.filters,
                groupBy: req.groupBy ?? null,
                shared: req.shared,
              });
            } else
              x = em.create(SavedReportRow, {
                id: newPublicId("savedReport"),
                tenantId: a.tenantID as never,
                name,
                reportKey: req.key,
                filters: req.filters as never,
                groupBy: req.groupBy ?? null,
                ownerUserId: a.userID as never,
                ownerName: await callerName(a),
                shared: req.shared,
                createdAt: new Date(),
              });
            await em.flush();
            return savedView(em, a, x);
          });
          await recordAudit(a, a.tenantID, {
            action: "report.saved",
            scopePath: rootOf(a),
            target: { type: "report", id: view.id, label: view.name },
            idempotencyKey: req.idempotencyKey,
          });
          return view;
        },
      );
    }),
);

/** The owner (or an owner / admin) removes a saved report; its schedules go with it. */
export const removeSavedReport = api(
  { expose: true, sensitive: true, auth: true, method: "DELETE", path: "/reports/saved/:id" },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    id: string;
  }): Promise<{ removed: boolean }> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("reports", a.tenantID);
      needView(a);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "removeSavedReport",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const name = await withTenant(orm, a, async (em) => {
            const x = await savedOr404(em, a, req.id);
            if (x.ownerUserId !== a.userID && !editsOthersReports(a))
              throw coded.permissionDenied(
                "reports_only_person_who_saved_it_can_2",
                "Only the person who saved it can remove it",
              );
            const schedules = await em.find(ScheduleRow, { savedReportId: x.id as never });
            for (const s of schedules) {
              const idx = await em.findOne(ScheduleIndexRow, { scheduleId: s.id as never });
              if (idx) em.remove(idx);
              em.remove(s);
            }
            em.remove(x);
            await em.flush();
            return x.name;
          });
          await recordAudit(a, a.tenantID, {
            action: "report.saved",
            scopePath: rootOf(a),
            target: { type: "report", id: req.id, label: name },
            changes: [{ field: "removed", after: true, class: "internal" }],
            idempotencyKey: req.idempotencyKey,
          });
          return { removed: true };
        },
      );
    }),
);

// --- recipients + schedules ------------------------------------------------------------------------------

/** A recipient's permissions, resolved from iam now (never from a stored copy). */
export async function recipientAccess(userId: string, tenantId: string) {
  const resolved = await iam.resolve({ userID: userId, tenantID: tenantId });
  const grants = toIamGrants({ userID: userId, grants: resolved.grants });
  const perms = resolvePermissions(grants, null);
  return {
    view: perms.has("reports.view"),
    finance: perms.has("reports.finance"),
    export: perms.has("reports.export"),
    role: consoleRoleOf({ grants: resolved.grants }) ?? "staff",
    grantedPaths: resolved.grantedPaths,
    /** Where the recipient holds `reports.view` (ACA-4047): a digest covers these paths only. */
    viewPaths: pathsHolding(grants, resolved.grantedPaths, ["reports.view"]),
  };
}

const mayReceive = (acc: Awaited<ReturnType<typeof recipientAccess>>, key: string) =>
  acc.view && (!reportDefinition(key as ReportKey).financeSensitive || acc.finance);

export const reportRecipients = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/reports/recipients" },
  async (): Promise<{ recipients: ReportRecipientWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("reports", a.tenantID);
      if (!can(a, "reports.export", null))
        throw coded.permissionDenied(
          "reports_your_role_cannot_schedule_reports",
          "Your role can't schedule reports",
        );
      const orm = await getOrm();
      const people = await withTenant(orm, a, (em) =>
        em.find(RptPersonRow, {}, { orderBy: { name: "asc" } }),
      );
      const out: ReportRecipientWire[] = [];
      for (const p of people) {
        if (p.erasedAt) continue; // an erased member is no recipient (ACA-2104)
        const acc = await recipientAccess(p.userId, a.tenantID);
        if (acc.view) out.push({ userId: p.userId, name: p.name, email: p.email, role: acc.role });
      }
      return { recipients: out };
    }),
);

async function scheduleView(em: Em, s: ScheduleRec): Promise<ReportScheduleViewWire> {
  const rep = (await em.findOne(SavedReportRow, { id: s.savedReportId as never }))!;
  const people = new Map(
    (await em.find(RptPersonRow, { userId: { $in: s.recipientUserIds as never[] } })).map((p) => [
      p.userId as string,
      p,
    ]),
  );
  return {
    id: s.id,
    savedReportId: s.savedReportId,
    cadence: s.cadence,
    weekday: s.weekday,
    dayOfMonth: s.dayOfMonth,
    hour: s.hour,
    timeZone: s.timeZone,
    recipientUserIds: [...s.recipientUserIds],
    attachCsv: s.attachCsv,
    active: s.active,
    createdBy: s.createdBy,
    lastRunAt: s.lastRunAt?.toISOString() ?? null,
    lastOutcome: s.lastOutcome ?? null,
    reportName: rep.name,
    reportKey: rep.reportKey,
    recipients: s.recipientUserIds.map((id) => ({
      userId: id,
      name: people.get(id)?.name ?? "Unknown",
      email: people.get(id)?.email ?? "",
    })),
    summary: describeSchedule(s as never),
    nextRunAt: s.active ? (s.nextRunAt?.toISOString() ?? null) : null,
  };
}

/**
 * Whether the caller may see a schedule at all: they made it, they receive it, or they hold
 * `reports.export`. `reportSchedules` lists only these, and `previewReportDigest` answers the
 * same not_found for any other, so the preview is never an oracle for who receives a digest
 * (ACA-4050).
 */
export const scheduleVisible = (a: AuthData, s: ScheduleRec) =>
  s.createdBy === a.userID ||
  s.recipientUserIds.includes(a.userID) ||
  can(a, "reports.export", null);

/** Input checks of `reportSchedules`: the generated wrapper runs them after the permission check. */
export function prepareReportSchedules(a: ActionContext["a"]) {
  needView(a);
}

/** The body of `reportSchedules`: the generated wrapper does the session, the permission, the transaction. */
export async function reportSchedulesHandler(
  { a, em }: ActionContext,
  _prepared: ReturnType<typeof prepareReportSchedules>,
): Promise<{ schedules: ReportScheduleViewWire[] }> {
  const out: ReportScheduleViewWire[] = [];
  for (const s of await em.find(ScheduleRow, {})) {
    const rep = await em.findOne(SavedReportRow, { id: s.savedReportId as never });
    if (!rep || !canSeeSaved(a, rep)) continue;
    if (!scheduleVisible(a, s)) continue;
    out.push(await scheduleView(em, s));
  }
  return { schedules: out };
}

interface SaveScheduleRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  id?: string;
  savedReportId: string;
  cadence: string;
  weekday: number;
  dayOfMonth: number;
  hour: number;
  recipientUserIds: string[];
  attachCsv: boolean;
  active: boolean;
}

/**
 * Recipients must be able to open the report (and export, for a CSV) — checked in iam now.
 * ACA-3228: a report that names people takes no CSV (flag `reports.exportGuard`).
 */
export const saveReportSchedule = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/reports/schedules" },
  async (req: SaveScheduleRequest): Promise<ReportScheduleViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("reports", a.tenantID);
      if (!can(a, "reports.export", reportNode(a, "reports.export")))
        throw coded.permissionDenied(
          "reports_your_role_cannot_schedule_reports",
          "Your role can't schedule reports",
        );
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "saveReportSchedule",
          key: req.idempotencyKey,
        },
        async () => {
          if (req.cadence !== "weekly" && req.cadence !== "monthly")
            throw coded.invalidArgument(
              "reports_cadence_is_weekly_monthly",
              "cadence is weekly | monthly",
            );
          const why = checkReportSchedule(req as never);
          if (why) throw coded.invalidArgument("reports_api_invalid_input", why);
          const orm = await getOrm();
          const rep = await withTenant(orm, a, (em) => savedOr404(em, a, req.savedReportId));
          // ACA-3228 (flag `reports.exportGuard`): a report that names people is never emailed as
          // a file; the export, with its reason and passkey, is the only way to it.
          await refuseCsvScheduleNamingPeople(req.attachCsv, rep);
          const tz = await withTenant(
            orm,
            a,
            async (em) => (await loadStore(em, () => false)).timeZone,
          );
          for (const id of req.recipientUserIds) {
            const acc = await recipientAccess(id, a.tenantID);
            if (!mayReceive(acc, rep.reportKey))
              throw coded.invalidArgument(
                "reports_recipient_cannot_open_this_report",
                "A recipient can't open this report, so they can't be sent it",
              );
            if (req.attachCsv && !acc.export)
              throw coded.invalidArgument(
                "reports_recipient_cannot_export_so",
                "A recipient can't export, so the CSV can't be attached for them",
              );
          }
          const view = await withTenant(orm, a, async (em) => {
            await rememberCaller(em, a);
            const fields = {
              savedReportId: rep.id,
              cadence: req.cadence,
              weekday: req.weekday,
              dayOfMonth: req.dayOfMonth,
              hour: req.hour,
              recipientUserIds: [...req.recipientUserIds],
              attachCsv: req.attachCsv,
              active: req.active,
            };
            let s: ScheduleRec;
            if (req.id) {
              const found = await em.findOne(ScheduleRow, { id: req.id as never });
              // Someone else's schedule is the academy root's to change (ACA-2649); to anyone
              // else it answers as missing, so a branch grant can't overwrite or probe it.
              if (!found || (found.createdBy !== a.userID && !editsOthersReports(a)))
                throw coded.notFound("reports_schedule_not_found", "schedule not found");
              s = Object.assign(found, fields);
            } else
              s = em.create(ScheduleRow, {
                id: newPublicId("reportSchedule"),
                tenantId: a.tenantID as never,
                ...fields,
                savedReportId: rep.id as never,
                timeZone: tz,
                createdBy: a.userID as never,
                lastRunAt: null,
                lastOutcome: null,
                nextRunAt: null,
              });
            s.nextRunAt = s.active ? nextReportRun(s as never, new Date()) : null;
            await em.flush();
            return scheduleView(em, s);
          });
          await withIndex(
            orm,
            view.id,
            a.tenantID,
            view.nextRunAt ? new Date(view.nextRunAt) : null,
          );
          await recordAudit(a, a.tenantID, {
            action: "report_schedule.saved",
            scopePath: rootOf(a),
            target: { type: "report_schedule", id: view.id, label: view.reportName },
            changes: [
              { field: "recipients", after: view.recipientUserIds.length, class: "internal" },
              { field: "active", after: view.active, class: "internal" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          return view;
        },
      );
    }),
);

/** Keep the cron's global index in step with a schedule. */
export async function withIndex(
  orm: Awaited<ReturnType<typeof getOrm>>,
  scheduleId: string,
  tenantId: string,
  nextRunAt: Date | null,
) {
  // guard-queries: global the schedule index spans tenants for the cron
  const em = orm.em.fork();
  await em.transactional(async (tx) => {
    const row = await tx.findOne(ScheduleIndexRow, { scheduleId: scheduleId as never });
    if (row) row.nextRunAt = nextRunAt;
    else
      tx.create(ScheduleIndexRow, {
        scheduleId: scheduleId as never,
        tenantId: tenantId as never,
        nextRunAt,
      });
  });
}

/**
 * Who previews a digest (ACA-3963): the paths where they hold `reports.view` (ACA-4047) and
 * whether they may export. A preview never shows more than the viewer could run themself.
 */
export interface DigestViewer {
  grantedPaths: readonly string[];
  exports: boolean;
}

/**
 * The digest one recipient would get, re-checking their permissions and computing the report
 * over THEIR grants that carry `reports.view` (a branch manager's digest only covers their branch;
 * a node where they hold only another role is left out, ACA-4047). With a `viewer` (a
 * preview, ACA-3963) the report is narrowed to the paths the viewer's grants cover too, and the
 * CSV needs the viewer's export permission as well, so a view-only member previewing a wider
 * recipient's digest sees only their own scope.
 */
export async function buildDigest(
  em: Em,
  tenantId: string,
  s: ScheduleRec,
  rep: SavedReportRec,
  recipientUserId: string,
  now: Date,
  viewer: DigestViewer | null = null,
): Promise<ReportDigestWire & { recipient: { name: string; email: string } }> {
  const acc = await recipientAccess(recipientUserId, tenantId);
  if (!mayReceive(acc, rep.reportKey))
    throw coded.failedPrecondition(
      "reports_this_recipient_can_no_longer_open_this",
      "This recipient can no longer open this report — it won't be sent to them",
    );
  const store = await loadStore(
    em,
    digestCovers({ grantedPaths: acc.viewPaths }, viewer && { grantedPaths: viewer.grantedPaths }),
  );
  const r = run(
    store,
    {
      key: rep.reportKey,
      filters: rep.filters as unknown as ReportFiltersWire,
      groupBy: rep.groupBy ?? undefined,
    },
    now,
  );
  const person = await em.findOne(RptPersonRow, { userId: recipientUserId as never });
  // ACA-3228 (flag `reports.exportGuard`): no CSV for a report that names people (link only, also
  // for a schedule saved before the guard) or past the 10,000-row stop. The CSV also needs the
  // recipient's export permission and, in a preview, the viewer's too (ACA-3963).
  const attach =
    digestCarriesCsv(s.attachCsv, acc.export, viewer && viewer.exports) &&
    (await digestMayAttachCsv(rep, r.table.rows.length));
  // "All branches" only when the digest's grants reach every team; a branch-only recipient's (or
  // a narrower caller's preview) label names only the branches it covers (ACA-3963).
  const branchWord = digestBranchWord(store.whole, store.teams.values());
  return {
    scheduleId: s.id,
    recipientUserId,
    reportTitle: rep.name,
    scopeLabel:
      branchWord === null
        ? r.scopeLabel
        : scopeLabel(store, cleanFilters(store, r.filters), r.range, branchWord),
    periodLabel: `${r.range.from} – ${r.range.to}`,
    highlights: r.highlights,
    preview: {
      columns: r.table.columns.map((c) => c.label),
      rows: r.table.rows
        .slice(0, 5)
        .map((row) => row.map((c, i) => cellText(store, c, r.table.columns[i]!.kind))),
    },
    totalRows: r.table.rows.length,
    reportUrl: `${CONSOLE}/reports/${rep.reportKey}?saved=${rep.id}`,
    csv: attach ? exportOf(store, r) : null,
    delivery: "waiting_on_provider",
    recipient: { name: person?.name ?? "Unknown", email: person?.email ?? "" },
  };
}

export const previewReportDigest = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/reports/schedules/:scheduleId/digest",
  },
  async (q: {
    scheduleId: string;
    recipientUserId?: Query<"recipientUserId">;
  }): Promise<ReportDigestWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("reports", a.tenantID);
      needView(a);
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        const s = await em.findOne(ScheduleRow, { id: q.scheduleId as never });
        const rep = s ? await em.findOne(SavedReportRow, { id: s.savedReportId as never }) : null;
        // One answer for "no such schedule", "not yours to see" and "not a recipient": a caller
        // can't learn whether a user id receives this digest by asking (ACA-4050). The schedule
        // must be one `reportSchedules` would list for the caller.
        const missing = () => coded.notFound("reports_schedule_not_found", "schedule not found");
        if (!s || !rep || !canSeeSaved(a, rep) || !scheduleVisible(a, s)) throw missing();
        // The caller must be able to run this report themself (finance on their node), and the
        // preview runs over THEIR grants as well as the recipient's (ACA-3963). Checked before the
        // recipient, so the refusal never depends on who the recipients are.
        needReport(a, rep.reportKey);
        const recipient = q.recipientUserId ?? s.recipientUserIds[0];
        if (!recipient || !s.recipientUserIds.includes(recipient)) throw missing();
        const { recipient: _r, ...digest } = await buildDigest(
          em,
          a.tenantID,
          s,
          rep,
          recipient,
          new Date(),
          {
            // Only where the caller holds reports.view (ACA-4047), never every granted path.
            grantedPaths: reportReach(a).grantedPaths,
            exports: can(a, "reports.export", reportNode(a, "reports.export")),
          },
        );
        return digest;
      });
    }),
);
