import type {
  AcademyRef,
  AgeBand,
  BandMix,
  Count,
  FindingSeverity,
  Idempotent,
  IsoDate,
  IsoDateTime,
  OfficialRef,
  Rate,
  ReportsThrough,
  SportKey,
} from "./common";
import type { CaseLadderStep } from "./cases";
import type { BriefItem, InspectionToday, SafetyCount } from "./overview";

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

export interface ScheduledReport {
  id: string;
  reportId: string;
  titleKey: string;
  /** Who saved the view the send is made from, when it is one. */
  savedBy: OfficialRef | null;
  /** Offices the saved view is cut to. Empty for all in reach. */
  officeIds: readonly string[];
  schedule: ReportSchedule;
  recipients: readonly OfficialRef[];
  format: ReportFormat;
  /** Language editions attached to the send. */
  editions: readonly string[];
  nextSend: IsoDateTime;
  lastSend: {
    at: IsoDateTime;
    recipients: number;
    /** A send that failed first and was sent again by itself. */
    retried?: { failedAt: IsoDateTime; reasonKey: string };
  };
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
}

export interface ReportExportsView {
  items: readonly ReportExport[];
  /** Exports this month, the listed ones included. */
  thisMonth: number;
  keptYears: number;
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

export interface ReportsApi {
  listReports(): Promise<ReportsCatalogue>;
  /** The two-page monthly report as data. The latest month when none is given. */
  getMinisterReport(query?: { month?: string }): Promise<MinisterReport>;
  /** Records an export (who, what, when, which format) and answers its line. */
  recordReportExport(
    input: { reportId: string; format: ReportFormat } & Idempotent,
  ): Promise<ReportExport>;
  listReportExports(): Promise<ReportExportsView>;
  setReportStarred(
    input: { reportId: string; starred: boolean } & Idempotent,
  ): Promise<{ reportId: string; starred: boolean }>;
}
