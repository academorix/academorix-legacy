import type {
  AcademyRef,
  AgeBand,
  AlertLevel,
  AsOf,
  BandedCount,
  BandMix,
  ClockTime,
  Count,
  FindingSeverity,
  InspectionKind,
  InspectionStatus,
  IsoDate,
  IsoDateTime,
  LngLat,
  OfficialRef,
  Rate,
  ReportsThrough,
  SportKey,
} from "./common";

/*
 * OVERVIEW domain: the command centre wall and the national overview. Level C (aggregated counts,
 * suppressed at source) plus level A and B facts about academies (names, licences).
 *
 * `scope` is a view filter, like the console's active scope: an office id or an area id, honoured
 * only inside the session's reach, otherwise `not_found`.
 */

/** What an alert is about. The words come from the catalogue; `params` fill them. */
export type AlertSignal =
  | "appeal_decision_due"
  | "licence_expiring"
  | "licence_lapsed"
  | "report_late"
  | "weather_alert"
  | "sessions_below_ratio"
  | "corrective_overdue"
  | "credential_expired"
  | "safeguarding_alert"
  /** An inspector reported an immediate danger on a visit: the duty officer's alert, beside the measure. */
  | "immediate_danger"
  | "evidence_overdue"
  | "complaint_logged"
  | "unlicensed_operator";

export interface AlertSummary {
  id: string;
  level: AlertLevel;
  signal: AlertSignal;
  /**
   * The academy, or `null` when the alert is about several academies or the official may not
   * know which (a safeguarding alert shown to anyone but the safeguarding lead).
   */
  academy: AcademyRef | null;
  /** Numbers and dates for the sentence: `{ days: 12 }`, `{ date: "2026-12-06" }`, `{ count: 2 }`. */
  params: Readonly<Record<string, string | number>>;
  since: IsoDateTime;
  /** True when the official sees only that the alert exists. */
  restricted: boolean;
  /** False for a restricted alert: there is nothing more this official may open. */
  canOpen: boolean;
  /** A serious alert kept at the top of every feed. */
  pinned: boolean;
}

export interface InspectionToday {
  id: string;
  time: ClockTime;
  academy: AcademyRef;
  kind: InspectionKind;
  inspector: OfficialRef;
  status: InspectionStatus;
  /** Findings recorded so far, by severity. Absent until the visit is done. */
  findings?: Partial<Record<FindingSeverity, number>>;
  place: LngLat;
}

/**
 * A safety count that is not a count of children as such (concerns raised, referrals, incidents,
 * emergency alerts). Exact at the level of an office or the whole jurisdiction; below that it is
 * banded around the authority's floor, as a per-academy safeguarding count is, because a 1 in a
 * small place can point at a family. (DPO to confirm the level at which banding starts.)
 */
export type SafetyCount = BandedCount;

/** One area on the map: how many academies and how they split by band. */
export interface RegionCluster {
  areaId: string;
  centre: LngLat;
  academies: number;
  bands: BandMix;
}

export interface WallView {
  /** The live counters' tick. */
  asOf: AsOf;
  /** The nightly run the standing figures come from. */
  workedOutAt: IsoDateTime;
  /**
   * `stale` when the server could not refresh the live counters: the figures are the last ones,
   * and the screen must say from when (`asOf.at`).
   */
  connection: "live" | "stale";
  live: {
    /** Academies that report sessions as they happen. */
    reportingAcademies: number;
    sessionsNow: number;
    athletesNow: Count;
  };
  licensed: {
    licensed: number;
    of: number;
    lapsed: number;
    pausedOrSuspended: number;
    expiringIn30Days: number;
  };
  staffVerified: { verified: number; of: number; pct: number };
  /** Share of sessions run within the adult to child ratio, last 30 days. */
  sessionsWithinRatio: Rate;
  regions: readonly RegionCluster[];
  /**
   * The same academies grouped by office, for a view too far out to tell the areas apart (the
   * wall, a country-wide zoom). The centre is among the office's areas.
   */
  offices: readonly {
    officeId: string;
    centre: LngLat;
    academies: number;
    bands: BandMix;
  }[];
  emergencies: readonly { id: string; kind: "weather" | "facility" | "security"; place: LngLat }[];
  alerts: {
    open: number;
    serious: number;
    warning: number;
    info: number;
    /** The feed, serious first. */
    top: readonly AlertSummary[];
  };
  inspectionsToday: readonly InspectionToday[];
  bands: BandMix & { scored: number; median: number };
  findings: { open: number } & Record<FindingSeverity, number>;
  cases: { open: number; appeals: number };
  /** Counts and times only. Never a case, a category or a name. */
  safeguarding: {
    concernsRaised30Days: SafetyCount;
    /** `null` where triage times are not part of the authority's links. */
    triagedOnTime: Rate | null;
  };
  /** Academies that did not report last night, for the "late" strip. Names for the first only. */
  late: { count: number; first: AcademyRef | null };
}

export type OverviewPeriod = "30d" | "term" | "year";

/** A headline the Assistant wrote from the national figures. Opening one only opens a list. */
export interface BriefItem {
  id: string;
  kind: "licences_expiring" | "corrective_overdue_office" | "sport_growth";
  params: Readonly<Record<string, string | number>>;
  /** Where "See …" goes, as an app route. */
  target: string;
}

export interface OverviewView {
  period: { key: OverviewPeriod; from: IsoDate; to: IsoDate };
  /** The office or area the figures are for, or `null` for everything in reach. */
  scope: string | null;
  asOf: AsOf;
  kpis: {
    academies: { total: number; licensed: number; applicants: number };
    licensed: { licensed: number; expiringIn30Days: number };
    athletes: { total: Count; girlsShare: Rate; boysShare: Rate };
    staffVerified: { verified: number; of: number; pct: number; expiringSoon: number };
    medianScore: { median: number; scored: number; provisional: number };
  };
  /** `null` when the authority has not agreed to AI processing, or the official may not use it. */
  brief: { from: IsoDateTime; items: readonly BriefItem[] } | null;
  bands: BandMix & {
    scored: number;
    /** Every academy in the four bands: the server adds it up (the Bands chart's "Open the N academies"). */
    total: number;
    movedThisMonth: { total: number; up: number; down: number };
    belowByGate: number;
  };
  expiring: {
    total: number;
    featured: {
      academy: AcademyRef;
      areaId: string;
      sport: SportKey;
      licenceNumber: string;
      reportsThrough: ReportsThrough;
      expires: IsoDate;
      renewal: "in_review" | "not_started";
    } | null;
    /** How many expire up to each date. */
    buckets: readonly { to: IsoDate; count: number }[];
  };
  /** One entry per office in view. */
  scoresByOffice: readonly {
    officeId: string;
    academies: number;
    scored: number;
    median: number;
    /** Scored academies in ten-point bins from 30 to 100 (the last bin is 90 to 100). */
    histogram: readonly number[];
    /** The index in `histogram` of the bin with most academies (the first, on a tie): the server names it. */
    modeBin: number;
  }[];
  bySport: readonly {
    /** `null` is the "N more sports" row. */
    sport: SportKey | null;
    moreSports?: number;
    athletes: Count;
    share: Rate;
    /** Change over the period, in percent. Absent when there is nothing to say. */
    growthPct?: number;
  }[];
  byAge: readonly { band: AgeBand; athletes: Count; share: Rate }[];
  byGender: { girls: Count; boys: Count; girlsShare: Rate; boysShare: Rate };
  safety: {
    incidents: {
      total: SafetyCount;
      injury: SafetyCount;
      illness: SafetyCount;
      behaviour: SafetyCount;
      nearMiss: SafetyCount;
    };
    signedOffInTime: Rate;
    sessionsWithinRatio: Rate;
    reportingAcademies: number;
    concernsRaised30Days: SafetyCount;
    /** `null` where triage times are not part of the authority's links. */
    triagedOnTime: Rate | null;
    /** `allWithinTime` is `null` where triage times are not part of the authority's links. */
    referrals: { made: SafetyCount; allWithinTime: boolean | null };
    emergencyAlertsToday: SafetyCount;
    academiesWithLead: { withLead: number; of: number };
  };
  inspections: {
    thisMonth: number;
    done: number;
    today: number;
    unannounced: number;
    openFindings: { total: number; academies: number } & Record<FindingSeverity, number>;
    correctiveOverdue: { total: number; byOffice: readonly { officeId: string; count: number }[] };
  };
  cases: {
    open: number;
    notice: number;
    warning: number;
    fineReference: number;
    measure: number;
    appeals: number;
  };
  /** Median score by month. `packChange` marks the month a new pack version came into force. */
  trend: readonly { month: IsoDate; median: number; packChange?: string }[];
}

export interface OverviewApi {
  getWall(query?: { scope?: string }): Promise<WallView>;
  getOverview(query?: { period?: OverviewPeriod; scope?: string }): Promise<OverviewView>;
}
