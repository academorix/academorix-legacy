import type {
  AcademyRef,
  AsOf,
  Band,
  ClockTime,
  Count,
  Idempotent,
  IsoDate,
  IsoDateTime,
  LicenceStatus,
  LocalizedText,
  OfficialRef,
  Page,
  PageQuery,
  Rate,
} from "./common";
import type { SafetyCount } from "./overview";

/*
 * SAFEGUARDING domain: counts and times only (level C). No case, no category, no note and no
 * name ever reaches the authority: a case stays with its academy's safeguarding lead. What
 * arrives is how many concerns were raised, whether each was triaged and referred in time, and
 * whether an academy names a lead and trains its staff.
 *
 * Figures by academy are for the role with `can.viewSafeguardingByAcademy` only. Everyone else
 * with the section receives the totals and the offices, `byAcademy: null` and `restrictedTo`
 * (who to ask). Below the level of an office every count is banded and every rate is `tooFew`.
 *
 * An authority's links carry triage times only once its privacy assessment covers them
 * (`triageTimes`). Until then the page is counts only: concerns, referrals, named leads, training.
 */

/** How urgent the academy's lead judged a concern at triage. It sets the time allowed. */
export type TriageSeverity = "immediate" | "high" | "medium" | "low";

/**
 * A share of safety events (concerns triaged in time). Its base is a safety count, which is
 * exact from the level of an office up, so the rate is shown there whatever its size; below
 * that level it is `tooFew`. (DPO to confirm, with the level at which safety counts are banded.)
 */
export type SafetyRate = Rate;

export interface SafeguardingFigures {
  concernsRaised30Days: SafetyCount;
  /** Concerns triaged within the required time, over 12 months. `null` where not shared. */
  triage: { rate: SafetyRate; onTime: SafetyCount; of: SafetyCount } | null;
  /** `null` where triage times are not shared. */
  triageOverdueNow: SafetyCount | null;
  referrals30Days: SafetyCount;
  /** Academies that name a safeguarding lead (a public fact of each academy). */
  namedLead: { withLead: number; of: number };
  /** Staff working with children whose safeguarding training is in date. Adults only. */
  training: { trained: number; of: number; pct: number };
}

export interface SafeguardingOfficeRow extends SafeguardingFigures {
  officeId: string;
  academies: number;
}

/** A triage that is past its time now. The academy is named to the safeguarding role only. */
export interface TriageOverdue {
  id: string;
  /** `null` when this official may not know which academy. */
  academy: AcademyRef | null;
  restricted: boolean;
  severity: TriageSeverity;
  raisedAt: IsoDateTime;
  dueAt: IsoDateTime;
  hoursOver: number;
  /** The academy's lead was contacted about it: when, and by whom. Safeguarding role only. */
  leadContact?: { at: ClockTime; by: OfficialRef };
}

export type SafeguardingLeadState = "lead_and_deputy" | "lead_only" | "none";

/** One academy, for the safeguarding role: exact counts of alerts, never of cases. */
export interface SafeguardingAcademyRow {
  academy: AcademyRef;
  areaId: string;
  officeId: string;
  /** `null` for an applicant with no athletes yet. */
  athletes: Count | null;
  concerns30Days: number;
  /** Small bases are sent as counts, never as a rate. `null` where triage times are not shared. */
  triage12Months: { onTime: number; of: number } | null;
  /** `null` where triage times are not shared. */
  overdueNow: number | null;
  overdue?: { dueAt: IsoDateTime; hoursOver: number };
  referrals30Days: number;
  lead: SafeguardingLeadState;
  /** Share of its staff with safeguarding training in date. `null` when it has no staff yet. */
  trainingPct: number | null;
}

/** An academy without a named safeguarding lead (a public fact), and whether it was asked. */
export interface AcademyWithoutLead {
  academy: AcademyRef;
  areaId: string;
  officeId: string;
  licenceStatus: LicenceStatus;
  band: Band;
  /** For an applicant: the day it applied. */
  appliedOn?: IsoDate;
  athletes: Count | null;
  /** The requirement sent to the academy, when one was. */
  asked: { on: IsoDate; dueOn: IsoDate; by: OfficialRef } | null;
  canAsk: boolean;
}

export interface SafeguardingView {
  period: { from: IsoDate; to: IsoDate };
  /** The office or area the figures are for, or `null` for everything in reach. */
  scope: string | null;
  asOf: AsOf;
  /**
   * Whether how fast each academy triages a concern is part of the authority's links (its signed
   * privacy assessment covers it). Where it is `not_shared` the server sends no triage time at
   * all: every triage field is `null`, `overdue` and `bySeverity` are empty, and whether a
   * referral was made in time is not said.
   */
  triageTimes: "shared" | "not_shared";
  /** `referralsAllWithinTime` is `null` where triage times are not shared. */
  kpis: SafeguardingFigures & { referralsAllWithinTime: boolean | null };
  overdue: readonly TriageOverdue[];
  /** One row per office wholly in view. */
  byOffice: readonly SafeguardingOfficeRow[];
  /** Triage times by severity over 12 months. Empty below the level of an office. */
  bySeverity: readonly {
    severity: TriageSeverity;
    /** The time the pack allows for triage, in hours. */
    targetHours: number;
    rate: SafetyRate;
    of: SafetyCount;
  }[];
  /**
   * For the safeguarding role: the academies the sample world names, overdue first, and how many
   * academies there are in view. `null` for everyone else.
   */
  byAcademy: { items: readonly SafeguardingAcademyRow[]; total: number } | null;
  /** Who the figures by academy are for, when they are not for this official. */
  restrictedTo: OfficialRef | null;
  withoutLead: {
    total: number;
    items: readonly AcademyWithoutLead[];
    /** Academies without a lead beyond the listed ones. The split is absent below an office. */
    more: { total: number; applicants?: number; provisional?: number };
    /** Days an academy is given to name a lead once asked. */
    dueInDays: number;
  };
  can: { viewByAcademy: boolean; askForLead: boolean };
}

/** The times the pack requires for a concern of one severity (board CcReferralFlow). */
export interface ReferralClock {
  severity: TriageSeverity;
  /** Hours the academy's lead has to triage a concern raised. */
  triageHours: number;
  /** Hours to report after triage. */
  referralHours: number;
}

/**
 * How a mandatory report travels (board CcReferralFlow): the academy reports to the body the law
 * names, and the authority learns only that it happened and whether in time. Counts and times
 * only: no case, child, reporter, body's reply or case id ever leaves the academy.
 */
export interface ReferralHandoff {
  asOf: AsOf;
  /** From the authority's pack: the clocks, never a literal in a screen. */
  clocks: readonly ReferralClock[];
  /** Minutes the academy's lead has to answer an immediate-risk concern before the deputy is called. */
  escalationMinutes: number;
  /** `null` where triage times are not part of the authority's links (the clocks stay). */
  triageTimes: "shared" | "not_shared";
  referrals: {
    made30Days: SafetyCount;
    /** `null` where triage times are not shared. */
    allWithinTime: boolean | null;
    /** Referrals made after the required time: the safeguarding lead only, else `null`. */
    late: SafetyCount | null;
  };
  byOffice: readonly { officeId: string; referrals30Days: SafetyCount }[];
  /**
   * A sample of what the academy's record holds and what leaves it, so the page can show both: the
   * body reported to, a masked reference, when, and the severity and time of triage. Invented.
   */
  example: {
    referredAt: IsoDateTime;
    to: LocalizedText;
    /** The body's reference, masked to the last four characters. */
    reference: string;
    severity: TriageSeverity;
    triagedAt: IsoDateTime;
    targetHours: number;
    /** `null` where triage times are not shared. */
    withinTime: boolean | null;
    /** What the count event carries: an academy code and nothing else of the academy's. */
    academyCode: string;
  };
  /** Who sees it by academy: the safeguarding lead. Everyone else by office and nationally. */
  can: { viewByAcademy: boolean };
}

/**
 * What the academies of the safeguarding view are ordered by. `overdue`: triage overdue first, then
 * most concerns (the default where triage times are shared; refused with `invalid_argument` where
 * they are not). `concerns`: most concerns in 30 days first (the default where they are not
 * shared). `training`: the lowest safeguarding training coverage first, an academy with no staff
 * last. Every order breaks a tie by the default order.
 */
export type SafeguardingAcademySort = "overdue" | "concerns" | "training";

export interface SafeguardingAcademiesQuery extends PageQuery {
  /** An office or an area inside reach: the same as the view's `scope`. */
  scope?: string;
  sort?: SafeguardingAcademySort;
}

export interface SafeguardingApi {
  /** How a referral reaches the authority: the clocks, the count by office and a sample record. */
  getReferralHandoff(): Promise<ReferralHandoff>;
  getSafeguarding(query?: { scope?: string }): Promise<SafeguardingView>;
  /**
   * The academies of the view, a cursor page at a time, in the order `sort` says: the table "By
   * academy". The safeguarding role only (`permission_denied` for anyone else, as `byAcademy: null`
   * says in the view). `total` is every academy in view, the ones the sample cannot name included.
   */
  listSafeguardingAcademies(
    query?: SafeguardingAcademiesQuery,
  ): Promise<Page<SafeguardingAcademyRow>>;
  /**
   * "Ask for a lead": adds the standard "a safeguarding lead is named" to the academy's
   * requirements, due in 14 days. The safeguarding role only.
   */
  requestSafeguardingLead(input: { academyId: string } & Idempotent): Promise<AcademyWithoutLead>;
}
