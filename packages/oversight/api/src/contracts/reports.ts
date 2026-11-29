import type {
  AcademyRef,
  AgeBand,
  BandedCount,
  BandMix,
  Count,
  FindingSeverity,
  Idempotent,
  IsoDate,
  IsoDateTime,
  OfficialRef,
  Page,
  PageQuery,
  Rate,
  ReportsThrough,
  Revisioned,
  SportKey,
} from "./common";
import type { CaseLadderStep } from "./cases";
import type { BriefItem, InspectionToday, SafetyCount } from "./overview";
import type { Delivery, ScheduledRun } from "./deliveries";
import type { ExportState } from "./exports";
import type { OfficialRole } from "./session";

/*
 * REPORTS domain: the catalogue, the scheduled sends, the minister's monthly report and the
 * record of exports. Level C: every figure is aggregated and suppressed exactly as on the
 * screens, and there is no unsuppressed export. Every export is recorded.
 */

export type ReportGroupKey =
  | "licensing"
  | "people"
  | "safety"
  | "participation"
  | "inspections_cases";

export type ReportFormat = "pdf" | "csv" | "xlsx";

export interface ReportCard {
  id: string;
  /** Catalogue keys of the title and the one-line description (`OVERSIGHT_TEXT_KEYS.report`). */
  titleKey: string;
  descriptionKey: string;
  /** `null` for a report made from several others, or a saved view. */
  group: ReportGroupKey | null;
  /** This official's own star. Nobody else sees it. */
  starred: boolean;
  /** When this official last ran it. */
  lastRun: IsoDateTime | null;
  /** True when the report is for another role: listed, never opened. */
  locked: boolean;
  restrictedTo?: OfficialRef;
  formats: readonly ReportFormat[];
  /** Whether the report holds figures about children (and so carries suppression). */
  childrenFigures: boolean;
  /** Where the report opens, as an app route. Absent until its page exists. */
  target?: string;
}

export type ReportSchedule =
  | { every: "month"; dayOfMonth: number; time: string }
  /** `weekday`: 1 is Monday, 7 is Sunday. */
  | { every: "week"; weekday: number; time: string };

/**
 * Who a schedule sends to, as the caller writes it. An `official` is one official of the authority
 * who may open reports; a `role` is every official who holds that role and may open reports, at the
 * time of each send; an `address` is a shared mailbox at one of the authority's allowed domains
 * (`ReportScheduleOptions.addressDomains`): never a person's own address. The privacy rules' person check
 * (`holdsAPerson`: digits, `ATH-` codes, email-like and date-of-birth patterns) refuses what it reads as a
 * person (`invalid_argument`); a real server may be stricter.
 */
export type ReportRecipientInput =
  | { kind: "official"; id: string }
  | { kind: "role"; role: OfficialRole }
  | { kind: "address"; address: string };

/** Who a schedule sends to, as it is read back. */
export type ReportRecipient =
  | { kind: "official"; official: OfficialRef }
  | {
      kind: "role";
      role: OfficialRole;
      /** How many officials hold it now and may open reports. */
      officials: number;
    }
  | { kind: "address"; address: string };

export interface ScheduledReport {
  id: string;
  /** Changes on every write to the schedule. Send it back with `updateReportSchedule`. */
  revision: string;
  reportId: string;
  titleKey: string;
  /** Who saved the view the send is made from, when it is one. */
  savedBy: OfficialRef | null;
  /** Offices the saved view is cut to. Empty for all in reach. */
  officeIds: readonly string[];
  schedule: ReportSchedule;
  recipients: readonly ReportRecipient[];
  format: ReportFormat;
  /** Language editions attached to the send. */
  editions: readonly string[];
  nextSend: IsoDateTime;
  /** `null` for a schedule made in the demo that has not sent yet. */
  lastSend: {
    at: IsoDateTime;
    recipients: number;
    /** A send that failed first and was sent again by itself. */
    retried?: { failedAt: IsoDateTime; reasonKey: string };
    /** What became of each message of that send (`listScheduledRuns` has every run). */
    deliveries?: readonly Delivery[];
  } | null;
  /** Who scheduled it in the demo's "Schedule a report" sheet; `null` for the sample schedules. */
  scheduledBy: OfficialRef | null;
  /** Whether the caller may remove it (the role with `exportReports`). */
  canRemove: boolean;
  /** What the caller may do with it: change it and send it now (the role with `exportReports`). */
  can: { edit: boolean; sendNow: boolean };
}

export interface ReportsCatalogue {
  groups: readonly { group: ReportGroupKey; reports: readonly ReportCard[] }[];
  /** Reports made from several others and saved views. They are not counted in `counts.reports`. */
  composed: readonly ReportCard[];
  scheduled: readonly ScheduledReport[];
  counts: { reports: number; starred: number; scheduled: number; exportsThisMonth: number };
  canExport: boolean;
}

/** One line of the record of exports. */
export interface ReportExport {
  id: string;
  at: IsoDateTime;
  by: OfficialRef;
  reportId: string;
  titleKey: string;
  format: ReportFormat;
  /**
   * What suppression did to the file: cells under the floor and cells hidden with them. `null`
   * when the report holds no figures about children.
   */
  suppression: { underFloor: number; hidden: number } | null;
  /** The export job this line is of (`requestExport`); absent for a file made on the device. */
  exportId?: string;
  /** The job's state now. Absent for a file made on the device. */
  state?: ExportState;
  /** When the job's file is deleted (24 hours after it was made); present while it is `ready`. */
  expiresAt?: IsoDateTime;
}

export interface ReportExportsView extends Page<ReportExport> {
  /** Exports this month, the listed ones included. */
  thisMonth: number;
  keptYears: number;
}

/** The record of exports is read a cursor page at a time, newest first. */
export interface ReportExportsQuery extends PageQuery {
  /** Only the exports of these reports (a page that lists its own reports' exports). Absent: all. */
  reportIds?: readonly string[];
}

export interface MinisterReport {
  reportId: string;
  /** `2026-11` */
  month: string;
  period: { from: IsoDate; to: IsoDate };
  issuedOn: IsoDate;
  workedOutAt: IsoDateTime;
  /** Language editions of the report. */
  editions: readonly string[];
  headline: {
    academies: number;
    licensed: number;
    athletes: Count;
    staffVerifiedPct: number;
    medianScore: number;
  };
  /** Three things this month, as kinds with their values (the overview's brief items). */
  headlines: readonly Pick<BriefItem, "id" | "kind" | "params">[];
  bands: BandMix & { scored: number; belowByGate: number };
  bandsByOffice: readonly (BandMix & { officeId: string; notScored: number; academies: number })[];
  expiring: {
    total: number;
    buckets: readonly { to: IsoDate; count: number }[];
    nearest: { academy: AcademyRef; expires: IsoDate; renewal: "in_review" | "not_started" } | null;
  };
  licences: {
    licensed: number;
    withConditions: number;
    expiringIn30Days: number;
    lapsed: number;
    pausedOrSuspended: number;
    applications: number;
    reportsThrough: Record<ReportsThrough, number>;
  };
  inspections: {
    thisMonth: number;
    done: number;
    today: number;
    unannounced: number;
    openFindings: { total: number } & Record<FindingSeverity, number>;
    correctiveOverdue: { total: number; byOffice: readonly { officeId: string; count: number }[] };
    onIssueDay: readonly Omit<InspectionToday, "place">[];
  };
  participation: {
    bySport: readonly {
      sport: SportKey | null;
      moreSports?: number;
      athletes: Count;
      share: Rate;
    }[];
    byAge: readonly { band: AgeBand; athletes: Count; share: Rate }[];
    byGender: { girls: Count; boys: Count; girlsShare: Rate; boysShare: Rate };
    /** Girls in the smallest sports by age band: true totals, cells suppressed with secondary. */
    girlsInSmallSports: {
      ageBands: readonly AgeBand[];
      rows: readonly { sport: SportKey; cells: readonly Count[]; total: Count }[];
      totals: readonly Count[];
      total: Count;
      hidden: { underFloor: number; secondary: number };
    };
  };
  /** Counts and times only. */
  safety: {
    incidents: Record<"total" | "injury" | "illness" | "behaviour" | "nearMiss", SafetyCount>;
    signedOffInTime: Rate;
    sessionsWithinRatio: Rate;
    reportingAcademies: number;
    concernsRaised30Days: SafetyCount;
    /** `null` where triage times are not part of the authority's links. */
    triagedOnTime: Rate | null;
    /** `allWithinTime` is `null` where triage times are not part of the authority's links. */
    referrals: { made: SafetyCount; allWithinTime: boolean | null };
    academiesWithLead: { withLead: number; of: number };
    trainingCoveragePct: number;
    emergencyAlerts: { count: SafetyCount; on: IsoDate; officeId: string | null };
  };
  cases: {
    open: number;
    byStep: Record<CaseLadderStep, number>;
    measuresInForce: { total: number; pauses: number; suspensions: number };
    appeals: { count: number; featured: { academy: AcademyRef; decisionDue: IsoDate } | null };
    /** The measure the public register shows, when one is in force. */
    onRegister: {
      academy: AcademyRef;
      pausedUntil: IsoDate;
      standardKey: string;
      appealInProgress: boolean;
    } | null;
  };
  nextMonth: {
    pack: {
      version: string;
      inForceFrom: IsoDate;
      graceDays: number;
      /** What the version changes, as a catalogue key (`OVERSIGHT_TEXT_KEYS.packChange`). */
      changeKey: string;
      academiesAffected: number;
    };
    licences: { expiring: number; by: IsoDate; inReview: number; notStarted: number };
    inspections: { month: string; planned: number; followUps: number };
  };
  preparedBy: OfficialRef;
  checkedBy: OfficialRef;
  /** Footer facts, as flags: the app holds the words. */
  footer: { aggregatedOnly: true; noChildNamed: true; floor: number; sampleData: boolean };
}

/**
 * A cell of a report, as the server sends it. A figure about children is a `count` or a `rate`
 * (suppressed on the server); a safety figure is `safety` (banded below an office, counts and times
 * only). `number`, `percent`, `days` and `minutes` are for adults, academies and clocks: never
 * for children. A label is an `office`, `academy`, `sport`, `age` or `word`.
 */
export type ReportCell =
  | { kind: "number"; n: number }
  | { kind: "percent"; pct: number }
  | { kind: "count"; value: Count }
  | { kind: "rate"; value: Rate }
  | { kind: "safety"; value: BandedCount }
  | { kind: "minutes"; n: number }
  | { kind: "days"; n: number }
  | { kind: "date"; date: IsoDate }
  | { kind: "office"; id: string }
  | { kind: "academy"; academy: AcademyRef }
  | { kind: "sport"; sport: SportKey }
  | { kind: "age"; band: AgeBand }
  /** A word of the catalogue (`OVERSIGHT_TEXT_KEYS.reportWord`). */
  | { kind: "word"; key: string }
  | { kind: "none" };

export interface ReportFigure {
  id: string;
  /** `OVERSIGHT_TEXT_KEYS.reportLabel`. */
  labelKey: string;
  value: ReportCell;
  hintKey?: string;
  /** Numbers the hint's sentence holds (never a name). */
  hintParams?: Readonly<Record<string, number>>;
}

export interface ReportColumn {
  id: string;
  /** `OVERSIGHT_TEXT_KEYS.reportLabel`. */
  labelKey: string;
}

export interface ReportRow {
  id: string;
  /** One cell per column; the first column is the row's label. */
  cells: readonly ReportCell[];
  /** A row that adds the others up: drawn as a total. */
  total?: boolean;
}

export interface ReportSection {
  id: string;
  titleKey: string;
  /** A note under the table, as a label key. */
  noteKey?: string;
  noteParams?: Readonly<Record<string, number>>;
  columns: readonly ReportColumn[];
  rows: readonly ReportRow[];
}

/** One report as data: the headline figures and the tables, cut to the caller's reach. */
export interface ReportDocument {
  reportId: string;
  titleKey: string;
  descriptionKey: string;
  group: ReportGroupKey | null;
  period: { from: IsoDate; to: IsoDate };
  issuedOn: IsoDate;
  workedOutAt: IsoDateTime;
  /** Whether the report holds figures about children (and so carries suppression). */
  childrenFigures: boolean;
  /** What suppression did to the report's cells; `null` when it holds none about children. */
  suppression: { underFloor: number; hidden: number } | null;
  figures: readonly ReportFigure[];
  sections: readonly ReportSection[];
  /**
   * A report about staff or other people: the named record is not part of it. The official asks
   * for it through a named record request.
   */
  namedRecordBehindRequest: boolean;
  /** For a report with no triage times where the authority's links do not carry them. */
  triageTimes: "shared" | "not_shared" | null;
  formats: readonly ReportFormat[];
  canExport: boolean;
  canSchedule: boolean;
  preparedBy: OfficialRef;
  footer: { aggregatedOnly: true; noChildNamed: true; floor: number; sampleData: boolean };
}

/** What the "Schedule a report" sheet offers: reports the caller may schedule and who may receive. */
export interface ReportScheduleOptions {
  reports: readonly {
    id: string;
    titleKey: string;
    formats: readonly ReportFormat[];
    childrenFigures: boolean;
  }[];
  /** Officials of the authority who may open reports (a link to Oversight, sign-in needed). */
  recipients: readonly OfficialRef[];
  /** Roles with at least one official who may open reports, with how many hold each now. */
  roles: readonly { role: OfficialRole; officials: number }[];
  /** The domains a shared mailbox may be at: the authority's own. Never a person's own address. */
  addressDomains: readonly string[];
  /** Language editions that can be attached. */
  editions: readonly string[];
  timeZone: string;
  /** The most recipients one schedule may have, of every kind counted together. */
  maxRecipients: number;
}

export interface ScheduleReportInput {
  reportId: string;
  schedule: ReportSchedule;
  recipients: readonly ReportRecipientInput[];
  format: ReportFormat;
  editions: readonly string[];
  /**
   * Send the first copy now, as well as at the schedule's times: the schedule's `lastSend` then
   * has the run's deliveries, and `listScheduledRuns` lists it (`trigger: "now"`).
   */
  sendNow?: boolean;
}

/**
 * What is changed on a schedule: the report stays the same (a different report is a different
 * schedule). Every field is sent whole, as in `ScheduleReportInput`.
 */
export interface UpdateReportScheduleInput
  extends Pick<ScheduleReportInput, "schedule" | "recipients" | "format" | "editions">, Revisioned {
  scheduleId: string;
}

export interface ReportsApi {
  listReports(): Promise<ReportsCatalogue>;
  /**
   * One report as data (every report but the minister's, which has its own call). `not_found` for
   * an unknown report, `permission_denied` for a report that is another role's. `scope` (an office or
   * an area) narrows the report to it before anything is counted, for the reports `REPORT_EXPORT_FILTERS`
   * lists (`invalid_argument`, field `scope`, for one that takes none; `not_found` for a scope outside reach).
   */
  getReport(query: { reportId: string; scope?: string }): Promise<ReportDocument>;
  /** Reports, recipients and editions the schedule sheet offers. `permission_denied` without `exportReports`. */
  getReportScheduleOptions(): Promise<ReportScheduleOptions>;
  /**
   * Schedules a report: a persisted fixture write, answered with the schedule line. A field the
   * server refuses comes back as `invalid_argument` with `details` naming it (`recipients`, a
   * recipient as `recipients.<index>`, `schedule`, `format`, `editions`); a schedule the same as
   * one that exists is `failed_precondition` with reason `already_scheduled`.
   */
  scheduleReport(input: ScheduleReportInput & Idempotent): Promise<ScheduledReport>;
  /**
   * Changes a schedule's times, recipients, format and editions. Answers the schedule line with its
   * new `revision`. `aborted` with reason `stale_revision` when `revision` is not the schedule's
   * current one (nothing is written); `invalid_argument` as for `scheduleReport`;
   * `failed_precondition` `already_scheduled` when the change makes it the same as another
   * schedule; `not_found` for an id that is not scheduled; `permission_denied` without
   * `exportReports`. A change that alters nothing answers the line as it stands. Audited.
   */
  updateReportSchedule(input: UpdateReportScheduleInput & Idempotent): Promise<ScheduledReport>;
  /**
   * Sends a schedule's report once now, as well as at its times: a run with `trigger: "now"` and a
   * delivery per recipient (a role is resolved to its officials at this moment). Answers the run;
   * its deliveries move on the server's clock (`listScheduledRuns`). `not_found` for an id that is
   * not scheduled; `failed_precondition` with reason `no_recipients` when nobody receives it now;
   * `permission_denied` without `exportReports`. Audited.
   */
  sendReportNow(input: { scheduleId: string } & Idempotent): Promise<ScheduledRun>;
  /** Removes a schedule. The sends already made stay in the record. */
  removeReportSchedule(input: { scheduleId: string } & Idempotent): Promise<{ scheduleId: string }>;
  /** The two-page monthly report as data. The latest month when none is given. */
  getMinisterReport(query?: { month?: string }): Promise<MinisterReport>;
  /**
   * Records an export (who, what, when, which format) and answers its line.
   *
   * @deprecated The file is made on the device from what the screen shows, and the server only
   * writes the line. Use `requestExport` (EXPORTS): the server builds the file, cut and suppressed
   * as on screen, and the same line gains the job's `exportId` and `state`.
   */
  recordReportExport(
    input: { reportId: string; format: ReportFormat } & Idempotent,
  ): Promise<ReportExport>;
  listReportExports(query?: ReportExportsQuery): Promise<ReportExportsView>;
  setReportStarred(
    input: { reportId: string; starred: boolean } & Idempotent,
  ): Promise<{ reportId: string; starred: boolean }>;
}
