/*
 * Wire types for reports, field-for-field with the @academorix/api `ReportsApi` contract
 * (branded ids and literal unions widen to string). `platform/service-kit/__tests__/contracts.test.ts` checks the
 * contract still fits these. Never `undefined` in a union (Encore's schema has no such type).
 */

export interface ReportFiltersWire {
  period: string;
  from?: string;
  to?: string;
  branchScopeId?: string | null;
  sportKey?: string | null;
  teamId?: string | null;
}

/**
 * Why a member needs an export that names people (ACA-3228). Written out, never computed over the
 * domain's list (an Encore request type); `ReportExportReason` in `@academorix/domain` is the same.
 */
export interface ReportExportReasonWire {
  kind: "family_letters" | "coach_planning" | "guardian_request" | "other";
  /** The member's own words: needed for "other". */
  note?: string;
}

export interface MoneyWire {
  amountMinor: number;
  currency: string;
}

export interface RangeWire {
  from: string;
  to: string;
}

export interface ReportColumnWire {
  key: string;
  label: string;
  kind: string;
}

export interface ReportTableWire {
  columns: ReportColumnWire[];
  rows: (string | number | null)[][];
  currency: string | null;
}

export interface HighlightWire {
  label: string;
  value: string;
  tone?: string;
}

export interface OptionWire {
  id: string;
  label: string;
}

export interface ReportCatalogWire {
  reports: {
    key: string;
    title: string;
    description: string;
    financeSensitive: boolean;
    available: boolean;
    reason: string | null;
  }[];
  /** Per-athlete reports (the term review): one athlete and a date range, never saved. */
  athleteReports: { key: string; title: string; description: string }[];
  can: { export: boolean; finance: boolean; schedule: boolean };
  options: {
    branches: OptionWire[];
    sports: OptionWire[];
    teams: (OptionWire & { branchScopeId: string; sportKey: string })[];
    coaches: OptionWire[];
  };
  timeZone: string;
  currency: string;
}

export interface AttendanceSummaryWire {
  sessions: number;
  marks: number;
  present: number;
  late: number;
  absent: number;
  excused: number;
  rate: number | null;
  lateRate: number | null;
  noShows: number;
  noShowRate: number | null;
  rsvpConfirmed: number;
  rsvpKept: number;
  rsvpAccuracy: number | null;
  walkIns: number;
}

export interface TrendPointWire {
  weekStart: string;
  rate: number | null;
  marks: number;
}

export interface RefWire {
  id: string;
  name: string;
}

export interface DropoutRiskWire {
  athlete: RefWire;
  team: RefWire | null;
  level: string;
  score: number;
  reasons: { signal: string; text: string; weight: number }[];
  recentRate: number | null;
  priorRate: number | null;
  lastAttendedAt: string | null;
}

export interface AttendanceAnalyticsWire {
  range: RangeWire;
  summary: AttendanceSummaryWire;
  previous: AttendanceSummaryWire;
  trend: TrendPointWire[];
  groupBy: string;
  groups: { key: string; label: string; summary: AttendanceSummaryWire }[];
  risk: DropoutRiskWire[];
  table: ReportTableWire;
}

export interface AthleteAttendanceWire {
  athlete: { id: string; name: string; photoUrl: string | null };
  teams: string[];
  range: RangeWire;
  summary: AttendanceSummaryWire;
  streaks: { current: number; longest: number; missedInARow: number };
  trend: TrendPointWire[];
  risk: DropoutRiskWire | null;
  sessions: {
    eventId: string;
    title: string;
    startsAt: string;
    teamName: string;
    status: string;
    rsvp: string | null;
  }[];
}

export interface ArrearsLineWire {
  invoiceId: string;
  number: string;
  payerUserId: string;
  athleteId: string;
  dueOn: string;
  daysOverdue: number;
  bucket: string;
  amountDueMinor: number;
}

export interface ArrearsAgeingWire {
  currency: string;
  asOf: string;
  buckets: { id: string; label: string; amountMinor: number; count: number }[];
  totalMinor: number;
  notYetDueMinor: number;
  lines: ArrearsLineWire[];
}

export interface ArrearsPayerRowWire {
  payerUserId: string;
  payerName: string;
  athleteNames: string[];
  invoices: number;
  oldestDaysOverdue: number;
  bucket: string;
  amountDue: MoneyWire;
}

export interface AttendanceDataWire {
  key: "attendance";
  attendance: AttendanceAnalyticsWire;
}
export interface RevenueDataWire {
  key: "revenue";
  months: { month: string; invoicedMinor: number; collectedMinor: number }[];
  invoiced: MoneyWire;
  collected: MoneyWire;
  collectionRate: number | null;
  pnlHref: string;
}
export interface ArrearsDataWire {
  key: "arrears";
  ageing: ArrearsAgeingWire;
  payers: ArrearsPayerRowWire[];
}
export interface RetentionDataWire {
  key: "retention";
  months: string[];
  cohorts: { cohort: string; size: number; retained: (number | null)[] }[];
  churn: {
    month: string;
    activeAtStart: number;
    joined: number;
    left: number;
    churnRate: number | null;
  }[];
  retainedOverRange: number | null;
}
export interface CoachDataWire {
  key: "coach_utilisation";
  weeks: number;
  rows: {
    coachId: string;
    name: string;
    title: string;
    delivered: number;
    cancelled: number;
    scheduled: number;
    deliveredMinutes: number;
    capacity: number;
    utilisation: number | null;
  }[];
}
export interface OccupancyDataWire {
  key: "venue_occupancy";
  rows: {
    venue: string;
    sessions: number;
    attendees: number;
    capacity: number;
    occupancy: number | null;
    rosterFill: number | null;
    avgAttendees: number;
  }[];
  facilitiesHref: string;
}
export interface FunnelDataWire {
  key: "enrollment_funnel";
  funnel: {
    steps: { id: string; label: string; reached: number; conversion: number | null }[];
    lost: number;
    open: number;
    overall: number | null;
  };
  bySource: { source: string; leads: number; won: number }[];
}

export type ReportDataWire =
  | AttendanceDataWire
  | RevenueDataWire
  | ArrearsDataWire
  | RetentionDataWire
  | CoachDataWire
  | OccupancyDataWire
  | FunnelDataWire;

export interface ReportRunWire {
  key: string;
  title: string;
  filters: ReportFiltersWire;
  range: RangeWire;
  generatedAt: string;
  scopeLabel: string;
  highlights: HighlightWire[];
  table: ReportTableWire;
  data: ReportDataWire;
  /**
   * ACA-3966: set when the rows name people and come a page at a time (at most 200): `table.rows`
   * and the matching person lists in `data` hold this page only. Absent: the whole run.
   */
  page?: ReportPageWire;
}

/**
 * One page of a run whose rows name people (ACA-3966). `cursor` values are opaque: send
 * `nextCursor` (or `previousCursor`) back as the run's `cursor` for the next (or previous) page.
 */
export interface ReportPageWire {
  /** The first row of this page, counted from 0. */
  offset: number;
  /** The most rows a page holds. */
  size: number;
  /** The rows of the whole run. */
  total: number;
  nextCursor: string | null;
  previousCursor: string | null;
}

/**
 * A recorded print (ACA-3228): the server checked the reason and the passkey for a page that names
 * people and wrote the `report.exported` record (format `print`); the console then opens the print
 * window, where Save as PDF lives.
 */
export interface ReportPrintWire {
  /** The rows of the printed run. */
  rows: number;
}

export interface ReportExportWire {
  filename: string;
  csv: string;
  rows: number;
}

export interface SavedReportViewWire {
  id: string;
  name: string;
  key: string;
  filters: ReportFiltersWire;
  groupBy?: string;
  ownerUserId: string;
  shared: boolean;
  createdAt: string;
  ownerName: string;
  mine: boolean;
  schedules: number;
}

export interface ReportScheduleViewWire {
  id: string;
  savedReportId: string;
  cadence: string;
  weekday: number;
  dayOfMonth: number;
  hour: number;
  timeZone: string;
  recipientUserIds: string[];
  attachCsv: boolean;
  active: boolean;
  createdBy: string;
  lastRunAt: string | null;
  lastOutcome: string | null;
  reportName: string;
  reportKey: string;
  recipients: { userId: string; name: string; email: string }[];
  summary: string;
  nextRunAt: string | null;
}

export interface ReportRecipientWire {
  userId: string;
  name: string;
  email: string;
  role: string;
}

export interface ReportDigestWire {
  scheduleId: string;
  recipientUserId: string;
  reportTitle: string;
  scopeLabel: string;
  periodLabel: string;
  highlights: HighlightWire[];
  preview: { columns: string[]; rows: string[][] };
  totalRows: number;
  reportUrl: string;
  csv: ReportExportWire | null;
  delivery: string;
}

export interface OwnerSnapshotWire {
  asOf: string;
  attendance: { rate30d: number | null; delta: number | null; atRisk: number; href: string };
  collections: {
    collectedThisMonth: MoneyWire;
    invoicedThisMonth: MoneyWire;
    rate: number | null;
    href: string;
  } | null;
  arrears: { total: MoneyWire; over60: MoneyWire; payers: number; href: string } | null;
  capacity: {
    occupancy: number | null;
    rosterFill: number | null;
    fullSquads: number;
    href: string;
  };
}

// --- dashboard analytics (analytics.ts; `AnalyticsApi` in @academorix/api) --------------------

/** A figure and the same-length period before it; null when nothing countable happened. */
export interface MetricWire {
  value: number | null;
  previous: number | null;
}

export interface RevenueMonthWire {
  month: string;
  invoicedMinor: number;
  collectedMinor: number;
}

export interface FunnelWire {
  steps: { id: string; label: string; reached: number; conversion: number | null }[];
  lost: number;
  open: number;
  overall: number | null;
}

export interface BranchComparisonRowWire {
  branchScopeId: string;
  name: string;
  activeAthletes: number;
  attendanceRate: number | null;
  collectedMinor: number | null;
  overdueMinor: number | null;
  rosterFill: number | null;
}

export interface AnalyticsOverviewWire {
  asOf: string;
  currency: string;
  scopeLabel: string;
  branchScopeId: string | null;
  can: { finance: boolean };
  kpis: {
    activeAthletes: MetricWire;
    attendanceRate: MetricWire;
    collectedThisMonth: MetricWire | null;
    overdue: MetricWire | null;
    newRegistrations: MetricWire;
    retention: MetricWire;
  };
  attendanceWeekly: TrendPointWire[];
  revenueMonthly: RevenueMonthWire[] | null;
  funnel: FunnelWire | null;
  branches: BranchComparisonRowWire[];
}

export interface AttendanceStatsWire {
  asOf: string;
  rate: MetricWire;
  weekly: TrendPointWire[];
  registers: { due: number; submitted: number; confirmed: number };
  atRisk: number;
  teams: { teamId: string; name: string; rate: MetricWire; sessions: number }[];
}

export interface FinanceStatsWire {
  asOf: string;
  currency: string;
  collected: MetricWire;
  invoiced: MetricWire;
  monthly: RevenueMonthWire[];
  overdue: MetricWire;
  ageing: { id: string; label: string; amountMinor: number; count: number }[];
  onTimeRate: MetricWire;
  /** 0–1: card payment attempts that succeeded, last 30 days vs the 30 before (null: none). */
  cardSuccessRate: MetricWire;
  refunds: { count: MetricWire; amountMinor: MetricWire };
  /**
   * Month-to-date figures billed in other currencies (second-region branches) with no rate
   * frozen at transaction time — never converted or added into the figures above (row 2.48).
   */
  otherCurrencies: CurrencyTotalsWire[];
  /**
   * Month-to-date figures billed in other currencies that ARE in the figures above at their
   * frozen rate: the amount as billed beside its reporting-currency amount (row 2.48).
   */
  convertedCurrencies: ConvertedTotalsWire[];
}

export interface ConvertedTotalsWire {
  /** The currency the money was billed in. */
  currency: string;
  invoicedMinor: number;
  invoicedReportingMinor: number;
  collectedMinor: number;
  collectedReportingMinor: number;
}

export interface CurrencyTotalsWire {
  currency: string;
  invoicedMinor: number;
  collectedMinor: number;
  overdueMinor: number;
}

export interface EnrollmentStatsWire {
  asOf: string;
  funnel: FunnelWire;
  newLeads: MetricWire;
  conversion: MetricWire;
  newRegistrations: MetricWire;
  bySource: { source: string; leads: number; won: number }[];
}

/** One delivery channel's outcomes (row 2.20, `comm.notification_delivery`). */
export interface ChannelDeliveryWire {
  /** `push`, `email`, `sms` or `whatsapp`. */
  channel: string;
  /** Delivered plus failed in the last 30 days (queued and skipped don't count). */
  attempted: number;
  failed: number;
  /** delivered ÷ attempted, last 30 days vs the 30 before (null: no attempts). */
  rate: MetricWire;
}

export interface EngagementStatsWire {
  asOf: string;
  /** Median seconds from a family message to the first staff reply (null: none answered). */
  responseTime: MetricWire;
  /** Family messages still waiting for a staff reply, opened in the last 30 days. */
  waitingForReply: number;
  /** Median seconds from a staff message to the first family read. */
  messageReadTime: MetricWire;
  /** 0–1: recipients who read an announcement sent in the last 30 days (vs the 30 before). */
  announcementReadRate: MetricWire;
  /** 0–1: guardians with an app session in the last 30 days (vs the 30 before). */
  appActiveFamilies: MetricWire;
  /** All channels together, then one entry per channel with attempts. */
  notificationDelivery: { overall: ChannelDeliveryWire; channels: ChannelDeliveryWire[] };
}

// --- term review (per athlete) ---------------------------------------------------------------------

export interface TermReviewAthletesWire {
  athletes: { id: string; name: string; teams: string[] }[];
}

export interface TermReviewWire {
  athlete: { id: string; name: string };
  teams: string[];
  /** staff | family. */
  audience: string;
  range: RangeWire;
  generatedAt: string;
  attendance: {
    sessions: number;
    present: number;
    late: number;
    absent: number;
    excused: number;
    rate: number | null;
  };
  /** Card numbers are left out of this copy (family audience under the academy's age limit). */
  numbersHidden: boolean;
  card: {
    count: number;
    lastAssessedOn: string | null;
    startOverall: number | null;
    endOverall: number | null;
    change: number | null;
    changed: string[];
  };
  goals: {
    set: number;
    achieved: number;
    items: { title: string; status: string; setOn: string; achievedOn: string | null }[];
  };
  awards: { name: string; level: string | null; period: string | null; issuedOn: string }[];
  /** Coach notes shared with the family only. */
  notes: { authorName: string; body: string; period: string | null; sharedOn: string }[];
}

export interface TermReviewExportWire {
  filename: string;
  /** csv | pdf. */
  format: string;
  /** RFC 4180; null for a PDF (the client prints `review`). */
  csv: string | null;
  rows: number;
  review: TermReviewWire;
}
