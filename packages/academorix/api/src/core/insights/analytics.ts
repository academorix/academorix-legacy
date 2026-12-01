import type {
  AgeingBucket,
  AttendanceTrendPoint,
  EnrollmentFunnel,
  Id,
  Iso,
  IsoDate,
  RevenueMonth,
} from "@academorix/domain";

/*
 * Analytics (console dashboards, list-page KPI strips; the mobile snapshot cards later).
 *
 * The same rule as Reports: every figure is DERIVED at read time from the owning modules'
 * records — registers, enrolments, the ledger and invoices, leads, goals, the desk — so a
 * corrected register or a refund corrects every dashboard. Nothing here is stored.
 *
 * Each figure carries the same-length period before it (`previous`), so a dashboard shows a
 * delta without a second request. Money is integer minor units in `currency`.
 *
 * Scope: tenant and actor come from the session. `branchScopeId` / `teamId` are VIEW FILTERS
 * (the header scope switcher), honoured only inside the caller's grants — a coach sees only
 * the teams they coach whatever they pass; a filter outside the caller's reach answers
 * `not_found`. Money figures need `reports.finance` and are null without it.
 *
 * Phase 2 moves these onto `services/academorix/insights/reports` (see ANALYTICS.md, "Phase 2 — endpoints needed").
 */

/** A figure and the same-length period before it; null when nothing countable happened. */
export interface Metric {
  value: number | null;
  previous: number | null;
}

/** View filters, honoured inside the caller's grants only. */
export interface AnalyticsQuery {
  branchScopeId?: string | null;
  teamId?: Id<"team"> | null;
}

// --- the academy overview (owner, admin, branch manager, finance) ------------------------

export interface BranchComparisonRow {
  branchScopeId: string;
  name: string;
  activeAthletes: number;
  /** 0–1 over the last 30 days. */
  attendanceRate: number | null;
  /** Collected this month (minor units); null without `reports.finance`. */
  collectedMinor: number | null;
  /** Overdue today (minor units); null without `reports.finance`. */
  overdueMinor: number | null;
  /** Rostered / capacity over the branch's active squads. */
  rosterFill: number | null;
}

export interface AnalyticsOverview {
  asOf: Iso;
  currency: string;
  /** "All branches" or the branch's name — for headings and accessible summaries. */
  scopeLabel: string;
  branchScopeId: string | null;
  can: { finance: boolean };
  kpis: {
    /** Athletes with a current enrolment today (previous: 30 days ago). */
    activeAthletes: Metric;
    /** 0–1, last 30 days vs the 30 before. */
    attendanceRate: Metric;
    /** Minor units, this month to date vs last month's same days. Null without finance. */
    collectedThisMonth: Metric | null;
    /** Minor units overdue today vs 30 days ago. Null without finance. */
    overdue: Metric | null;
    /** Athletes whose first enrolment started in the last 30 days vs the 30 before. */
    newRegistrations: Metric;
    /** 0–1: enrolments active at the start of the last 6 months still active (vs the 6 before). */
    retention: Metric;
  };
  /** 12 weeks, oldest first. */
  attendanceWeekly: readonly AttendanceTrendPoint[];
  /** 6 months, oldest first; null without finance. */
  revenueMonthly: readonly RevenueMonth[] | null;
  /** Leads created in the last 90 days; null when the caller can't read the CRM. */
  funnel: EnrollmentFunnel | null;
  /** One row per branch in view (empty when a single branch is selected). */
  branches: readonly BranchComparisonRow[];
}

// --- attendance (coach dashboard, registers, teams) ---------------------------------------

export interface TeamAttendanceRow {
  teamId: Id<"team">;
  name: string;
  /** 0–1, last 30 days vs the 30 before. */
  rate: Metric;
  sessions: number;
}

export interface AttendanceStats {
  asOf: Iso;
  /** 0–1, last 30 days vs the 30 before. */
  rate: Metric;
  /** 12 weeks, oldest first. */
  weekly: readonly AttendanceTrendPoint[];
  registers: {
    /** Sessions that ended in the last 14 days whose register isn't submitted yet. */
    due: number;
    submitted: number;
    confirmed: number;
  };
  /** Explainable drop-out risk (last 4 weeks vs the 4 before). */
  atRisk: number;
  teams: readonly TeamAttendanceRow[];
}

// --- finance (finance role, owner, admin) -------------------------------------------------

export interface FinanceStats {
  asOf: Iso;
  currency: string;
  /** Minor units: this month to date vs last month's same days. */
  collected: Metric;
  /** Minor units invoiced (due) this month to date vs last month's same days. */
  invoiced: Metric;
  /** 6 months, oldest first. */
  monthly: readonly RevenueMonth[];
  /** Minor units overdue today vs 30 days ago. */
  overdue: Metric;
  ageing: readonly { id: AgeingBucket; label: string; amountMinor: number; count: number }[];
  /**
   * 0–1: invoices due in the last 30 days that were paid by their due date (vs the 30
   * before).
   */
  onTimeRate: Metric;
  /**
   * 0–1: card payment attempts the provider settled in the last 30 days that succeeded (vs the
   * 30 before); `null` with no attempts. From `payment_attempts` in commerce (ANALYTICS.md
   * `fin.card_success_rate`).
   */
  cardSuccessRate: Metric;
  refunds: { count: Metric; amountMinor: Metric };
  /**
   * Money billed by branches in a currency other than `currency` (a second region), this month
   * to date; overdue as of today. Rows with a rate frozen at transaction time (decision D-2)
   * count in the figures above at their frozen amounts — what is listed here is the remainder
   * with no frozen rate, never converted or added into the figures above.
   */
  otherCurrencies: readonly CurrencyTotals[];
  /** Month-to-date money from other currencies already in the totals, as billed and as converted. */
  convertedCurrencies: readonly ConvertedTotals[];
}

export interface ConvertedTotals {
  /** The currency the money was billed in. */
  currency: string;
  invoicedMinor: number;
  invoicedReportingMinor: number;
  collectedMinor: number;
  collectedReportingMinor: number;
}

export interface CurrencyTotals {
  currency: string;
  invoicedMinor: number;
  collectedMinor: number;
  overdueMinor: number;
}

// --- enrollment & CRM ---------------------------------------------------------------------

export interface EnrollmentStats {
  asOf: Iso;
  /** Leads created in the last 90 days. */
  funnel: EnrollmentFunnel;
  /** Leads created, last 30 days vs the 30 before. */
  newLeads: Metric;
  /** Leads won / leads created, last 90 days vs the 90 before. */
  conversion: Metric;
  newRegistrations: Metric;
  bySource: readonly { source: string; leads: number; won: number }[];
}

// --- development --------------------------------------------------------------------------

export interface DevelopmentStats {
  asOf: Iso;
  goals: {
    active: number;
    behind: number;
    dueSoon: number;
    proposed: number;
    /** Achieved, last 30 days vs the 30 before (by `achievedAt`). */
    achieved: Metric;
    /** Missed (due date passed unmet), last 30 days vs the 30 before (by `missedAt`). */
    missed: Metric;
  };
}

// --- engagement (row 2.20) ----------------------------------------------------------------

/** One delivery channel's outcomes (ANALYTICS.md `comm.notification_delivery`). */
export interface ChannelDeliveryStat {
  /** `push`, `email`, `sms` or `whatsapp`. */
  channel: string;
  /** Delivered plus failed in the last 30 days (queued and skipped don't count). */
  attempted: number;
  failed: number;
  /** 0–1: delivered ÷ attempted, last 30 days vs the 30 before; null with no attempts. */
  rate: Metric;
}

/**
 * How families are answered, read and reached (ANALYTICS.md section 8). Academy-wide: messages,
 * deliveries and app sessions keep no branch. A figure whose source was unavailable is null.
 */
export interface EngagementStats {
  asOf: Iso;
  /** Median seconds from a family message to the first staff reply; last 30 days vs the 30 before. */
  responseTime: Metric;
  /** Family messages still waiting for a staff reply, opened in the last 30 days. */
  waitingForReply: number;
  /** Median seconds from a staff message to the first family read. */
  messageReadTime: Metric;
  /** 0–1: recipients who read an announcement sent in the period. */
  announcementReadRate: Metric;
  /** 0–1: guardians with an app session in the period. */
  appActiveFamilies: Metric;
  /** All channels together, and one entry per channel with attempts. */
  notificationDelivery: { overall: ChannelDeliveryStat; channels: readonly ChannelDeliveryStat[] };
}

// --- the front desk's day -----------------------------------------------------------------

export interface FrontDeskToday {
  date: IsoDate;
  sessions: number;
  expected: number;
  checkedIn: number;
  pickedUp: number;
  visitorsOnSite: number;
  /** Open invoices due today, and those already overdue. Null when the caller can't take payments. */
  paymentsDue: {
    currency: string;
    today: number;
    todayMinor: number;
    overdue: number;
    overdueMinor: number;
  } | null;
}

export interface AnalyticsApi {
  /** `reports.view`: the academy overview (money parts need `reports.finance`). */
  analyticsOverview(q?: AnalyticsQuery): Promise<AnalyticsOverview>;
  /** `reports.view`, or a coach (their own teams only). */
  attendanceStats(q?: AnalyticsQuery): Promise<AttendanceStats>;
  /** `reports.finance`. */
  financeStats(q?: AnalyticsQuery): Promise<FinanceStats>;
  /** `reports.view` and the CRM's own permission. */
  enrollmentStats(q?: AnalyticsQuery): Promise<EnrollmentStats>;
  /** `reports.view`, or a coach (their own teams only). */
  developmentStats(q?: AnalyticsQuery): Promise<DevelopmentStats>;
  /** `reports.view`: message response and read times, delivery by channel, announcement reads, app use. */
  engagementStats(): Promise<EngagementStats>;
  /** Roles that work the front desk. */
  frontDeskToday(): Promise<FrontDeskToday>;
}
