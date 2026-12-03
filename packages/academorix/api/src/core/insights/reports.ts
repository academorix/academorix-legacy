import { consoleRolesWith } from "@academorix/iam";
import type {
  AgeingBucket,
  ReportExportReason,
  AthleteReportDefinition,
  ArrearsAgeing,
  AttendanceDimension,
  AttendanceGroupRow,
  AttendanceStatus,
  AttendanceStreaks,
  AttendanceSummary,
  AttendanceTrendPoint,
  ChurnMonth,
  CoachUtilisationRow,
  DropoutRisk,
  EnrollmentFunnel,
  Id,
  Iso,
  IsoDate,
  Money,
  ReportDefinition,
  ReportFilters,
  ReportKey,
  ReportSchedule,
  ReportScheduleId,
  ReportTable,
  QueuedJob,
  RetentionCohort,
  RevenueMonth,
  RsvpStatus,
  SavedReport,
  SavedReportId,
  ScheduleCadence,
  TermReview,
  TermReviewAudience,
  TermReviewFormat,
  VenueOccupancyRow,
} from "@academorix/domain";

import type { AnalyticsApi } from "./analytics";
import type { Idempotent } from "../idempotency";

export * from "./analytics";

/*
 * Reports & analytics (M5 attendance analytics, M11 reporting) — the
 * `services/academorix/academy/reporting` sub-domain later.
 *
 * Every figure is DERIVED at read time from the owning modules' records: registers +
 * RSVPs (scheduling), the double-entry ledger and invoices (commerce), enrolments
 * (athletes), leads (enrollment CRM), sessions + squads (scheduling / teams). Nothing is
 * copied into a reporting store, so a corrected register or a refund corrects every report.
 *
 * Permissions (iam): `reports.view` for every report; revenue + arrears also need
 * `reports.finance` (owner / admin / finance); CSV export and schedules need
 * `reports.export` and are audited. The enrollment funnel additionally goes through the
 * CRM's own `adminLeads`, so it follows the CRM's permission too. Tenant and actor come
 * from the session.
 */

/** Console roles that open Reports & exports. Derived from @academorix/iam. */
export const REPORT_ROLES = consoleRolesWith("reports.view");
/** Console roles that see revenue and arrears. */
export const FINANCE_REPORT_ROLES = consoleRolesWith("reports.finance");

export interface ReportOption {
  id: string;
  label: string;
}

export interface ReportCatalog {
  reports: readonly (ReportDefinition & { available: boolean; reason: string | null })[];
  /** Per-athlete reports (the term review): one athlete and a date range, never saved. */
  athleteReports: readonly AthleteReportDefinition[];
  can: { export: boolean; finance: boolean; schedule: boolean };
  options: {
    branches: readonly ReportOption[];
    sports: readonly ReportOption[];
    teams: readonly (ReportOption & { branchScopeId: string; sportKey: string })[];
    coaches: readonly ReportOption[];
  };
  timeZone: string;
  currency: string;
}

// --- attendance analytics -------------------------------------------------------------------

export interface AttendanceAnalyticsQuery extends ReportFilters {
  groupBy: AttendanceDimension;
  coachStaffId?: Id<"staff"> | null;
}

export interface AttendanceAnalytics {
  range: { from: IsoDate; to: IsoDate };
  summary: AttendanceSummary;
  /** The same-length period just before, for the deltas. */
  previous: AttendanceSummary;
  trend: readonly AttendanceTrendPoint[];
  groupBy: AttendanceDimension;
  groups: readonly AttendanceGroupRow[];
  /** Explainable drop-out risk as of today (last 4 weeks vs the 4 before). */
  risk: readonly DropoutRisk[];
  table: ReportTable;
}

export interface AthleteAttendanceSession {
  eventId: Id<"event">;
  title: string;
  startsAt: Iso;
  teamName: string;
  status: AttendanceStatus;
  rsvp: RsvpStatus | null;
}

export interface AthleteAttendance {
  athlete: { id: Id<"athlete">; name: string; photoUrl: string | null };
  teams: readonly string[];
  range: { from: IsoDate; to: IsoDate };
  summary: AttendanceSummary;
  streaks: AttendanceStreaks;
  trend: readonly AttendanceTrendPoint[];
  risk: DropoutRisk | null;
  /** Newest first. */
  sessions: readonly AthleteAttendanceSession[];
}

// --- the other reports ------------------------------------------------------------------------

export interface ArrearsPayerRow {
  payerUserId: Id<"user">;
  payerName: string;
  athleteNames: readonly string[];
  invoices: number;
  oldestDaysOverdue: number;
  bucket: AgeingBucket;
  amountDue: Money;
}

export type ReportData =
  | { key: "attendance"; attendance: AttendanceAnalytics }
  | {
      key: "revenue";
      months: readonly RevenueMonth[];
      invoiced: Money;
      collected: Money;
      collectionRate: number | null;
      /** The P&L (revenue recognised, minus costs) lives in finance ops — link, don't repeat. */
      pnlHref: string;
    }
  | { key: "arrears"; ageing: ArrearsAgeing; payers: readonly ArrearsPayerRow[] }
  | {
      key: "retention";
      months: readonly string[];
      cohorts: readonly RetentionCohort[];
      churn: readonly ChurnMonth[];
      retainedOverRange: number | null;
    }
  | { key: "coach_utilisation"; weeks: number; rows: readonly CoachUtilisationRow[] }
  | {
      key: "venue_occupancy";
      rows: readonly VenueOccupancyRow[];
      /** Facility time utilisation (hours booked vs open) is the facilities report. */
      facilitiesHref: string;
    }
  | {
      key: "enrollment_funnel";
      funnel: EnrollmentFunnel;
      bySource: readonly { source: string; leads: number; won: number }[];
    };

export interface ReportRun {
  key: ReportKey;
  title: string;
  filters: ReportFilters;
  range: { from: IsoDate; to: IsoDate };
  generatedAt: Iso;
  /** Plain-language filter line for print headers and emails ("Downtown · Football · 1–28 Sep"). */
  scopeLabel: string;
  /** Up to four headline figures, pre-formatted. */
  highlights: readonly { label: string; value: string; tone?: "danger" | "warning" }[];
  table: ReportTable;
  data: ReportData;
  /**
   * ACA-3966: set when the rows name people and come a page at a time (at most 200): `table.rows`
   * and the person lists in `data` hold this page only. Absent: the whole run.
   */
  page?: ReportPage;
}

/** One page of a run whose rows name people (ACA-3966); the cursors are opaque. */
export interface ReportPage {
  /** The first row of this page, counted from 0. */
  offset: number;
  /** The most rows a page holds. */
  size: number;
  /** The rows of the whole run. */
  total: number;
  nextCursor: string | null;
  previousCursor: string | null;
}

export interface RunReportInput {
  key: ReportKey;
  filters: ReportFilters;
  /** attendance: the breakdown. */
  groupBy?: AttendanceDimension;
  /**
   * ACA-3966: a page of rows that name people, as the last run's `page.nextCursor` or
   * `page.previousCursor`; none for the first page. The server counts such pages per member.
   */
  cursor?: string;
}

/**
 * An export (ACA-3228): the run, and why the member needs the file when its rows name people
 * (`reportNamesPeople` in `@academorix/domain`). The server decides whether the reason is needed
 * and refuses without one while the flag `reports.exportGuard` is on.
 */
export interface ExportReportInput extends RunReportInput {
  reason?: ReportExportReason;
}

/**
 * A recorded Print / save as PDF (ACA-3228): the server wrote the `report.exported` record (format
 * `print`) after the reason step, and the console opens the print window.
 */
export interface ReportPrintRecord {
  /** The rows of the printed run. */
  rows: number;
}

export interface ReportExport {
  filename: string;
  /** RFC 4180, CRLF; formulas neutralised. */
  csv: string;
  rows: number;
}

// --- term review (per athlete) ---------------------------------------------------------------

/** An athlete the caller may open a term review for (on a team under their grants). */
export interface TermReviewAthlete {
  id: Id<"athlete">;
  name: string;
  teams: readonly string[];
}

export interface TermReviewQuery {
  period: ReportFilters["period"];
  /** Only with period "custom". */
  from?: IsoDate;
  to?: IsoDate;
  /** "family" drops card numbers where the academy hides them by age. Default "staff". */
  audience?: TermReviewAudience;
}

export interface TermReviewExport {
  filename: string;
  format: TermReviewFormat;
  /** RFC 4180, CRLF; null for a PDF (print `review`). */
  csv: string | null;
  rows: number;
  review: TermReview;
}

// --- saved + scheduled ----------------------------------------------------------------------

export interface SavedReportView extends SavedReport {
  ownerName: string;
  mine: boolean;
  schedules: number;
}

/** The layout overview's count of saved reports shared with every member (G5, ACA-1249). */
export interface SavedReportSummary {
  shared: number;
}

export interface SaveReportInput extends Idempotent {
  id?: SavedReportId;
  name: string;
  key: ReportKey;
  filters: ReportFilters;
  groupBy?: AttendanceDimension;
  shared: boolean;
}

export interface ReportScheduleView extends ReportSchedule {
  reportName: string;
  reportKey: ReportKey;
  recipients: readonly { userId: Id<"user">; name: string; email: string }[];
  /** "Every Monday at 07:00". */
  summary: string;
  nextRunAt: Iso | null;
}

export interface SaveReportScheduleInput extends Idempotent {
  id?: ReportScheduleId;
  savedReportId: SavedReportId;
  cadence: ScheduleCadence;
  weekday: number;
  dayOfMonth: number;
  hour: number;
  recipientUserIds: readonly Id<"user">[];
  attachCsv: boolean;
  active: boolean;
}

export interface ReportRecipientOption {
  userId: Id<"user">;
  name: string;
  email: string;
  role: string;
}

/**
 * What the `report-digest` email template (@academorix/emails) renders. Built by the
 * reporting job per recipient, re-checking that recipient's permissions at send time.
 */
export interface ReportDigest {
  scheduleId: ReportScheduleId;
  recipientUserId: Id<"user">;
  reportTitle: string;
  scopeLabel: string;
  periodLabel: string;
  highlights: readonly { label: string; value: string; tone?: "danger" | "warning" }[];
  /** First rows of the table, as display strings. */
  preview: { columns: readonly string[]; rows: readonly (readonly string[])[] };
  totalRows: number;
  reportUrl: string;
  /** Null when the recipient can't export — the email links instead of attaching. */
  csv: ReportExport | null;
  /** Always "waiting_on_provider" until Resend is wired (see cbc6fc6270:docs/history/REMAINING-TASKS.md 13.11). */
  delivery: "waiting_on_provider" | "sent";
}

// --- owner snapshot (overview KPI tiles + mobile cards) -------------------------------------

export interface OwnerSnapshot {
  asOf: Iso;
  attendance: {
    rate30d: number | null;
    /** Percentage points vs the 30 days before. */
    delta: number | null;
    atRisk: number;
    href: string;
  };
  /** Null without `reports.finance`. */
  collections: {
    collectedThisMonth: Money;
    invoicedThisMonth: Money;
    rate: number | null;
    href: string;
  } | null;
  /** Null without `reports.finance`. */
  arrears: {
    total: Money;
    over60: Money;
    payers: number;
    href: string;
  } | null;
  capacity: {
    /** Attendees / squad capacity over the last 4 weeks' delivered sessions. */
    occupancy: number | null;
    /** Rostered / capacity across active squads. */
    rosterFill: number | null;
    fullSquads: number;
    href: string;
  };
}

/** Reports, plus the dashboard analytics (`./analytics`) that share their derivations. */
export interface ReportsApi extends AnalyticsApi {
  reportCatalog(): Promise<ReportCatalog>;
  attendanceAnalytics(q: AttendanceAnalyticsQuery): Promise<AttendanceAnalytics>;
  athleteAttendance(athleteId: Id<"athlete">, q: ReportFilters): Promise<AthleteAttendance>;
  runReport(input: RunReportInput): Promise<ReportRun>;
  /**
   * Needs `reports.export`; audited as `report.exported`. A background job (row 20.14): answers
   * the job at once; the finished job carries the CSV as a file only the caller can download.
   * ACA-3228: rows that name people need `reason` and a fresh passkey or app code
   * (`step_up_required`); past 10,000 rows it refuses with `reports_too_many_rows`.
   */
  exportReport(input: Idempotent & ExportReportInput): Promise<QueuedJob>;
  /**
   * `POST /reports/print` (ACA-3228): records Print / save as PDF before the console opens the
   * print window. `reports.export`; the same guard as the CSV (reason and a fresh passkey or app
   * code when the rows name people, the 10,000-row stop); audited as `report.exported`, format
   * `print`.
   */
  recordReportPrint(input: Idempotent & ExportReportInput): Promise<ReportPrintRecord>;

  /** Athletes on the teams the caller's grants cover, by name. `reports.view`. */
  termReviewAthletes(): Promise<readonly TermReviewAthlete[]>;
  /** One athlete's term: attendance, card change, goals, awards, shared coach notes. */
  termReview(athleteId: Id<"athlete">, q: TermReviewQuery): Promise<TermReview>;
  /**
   * CSV, or the review to print as PDF. Needs `reports.export`; audited as `report.exported`.
   * ACA-3228: the review names its athlete, so both formats need `reason` and a fresh passkey or
   * app code (`step_up_required`) while the flag `reports.exportGuard` is on.
   */
  exportTermReview(
    input: Idempotent &
      TermReviewQuery & {
        athleteId: Id<"athlete">;
        format: TermReviewFormat;
        reason?: ReportExportReason;
      },
  ): Promise<TermReviewExport>;

  savedReports(): Promise<readonly SavedReportView[]>;
  /**
   * `GET /reports/saved/summary` — how many saved reports the academy shares (a count only; the
   * layout overview, G5). Needs `reports.view` and `settings.tenant.edit`; `failed_precondition`
   * (`reports_layout_overview_off`) while `console.layoutOverview` is off.
   */
  savedReportSummary(): Promise<SavedReportSummary>;
  saveReport(input: SaveReportInput): Promise<SavedReportView>;
  /** Only the owner (or an owner / admin) removes a saved report; its schedules go with it. */
  removeSavedReport(input: Idempotent & { id: SavedReportId }): Promise<{ removed: true }>;

  reportRecipients(): Promise<readonly ReportRecipientOption[]>;
  reportSchedules(): Promise<readonly ReportScheduleView[]>;
  saveReportSchedule(input: SaveReportScheduleInput): Promise<ReportScheduleView>;
  /** The digest the next run would send to one recipient (preview; nothing is sent). */
  previewReportDigest(q: {
    scheduleId: ReportScheduleId;
    recipientUserId?: Id<"user">;
  }): Promise<ReportDigest>;

  ownerSnapshot(): Promise<OwnerSnapshot>;
}
