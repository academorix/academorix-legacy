import type {
  AcademyRef,
  Band,
  ClockTime,
  Count,
  FindingSeverity,
  InspectionKind,
  IsoDate,
  LicenceStatus,
  Rate,
  SportKey,
  TextRef,
} from "./common";
import type { PillarScore } from "./entities";

/*
 * COMPARE (board CcCompare): up to four academies side by side, against the pack in force. Every
 * academy must be inside the caller's reach: one that is not answers `not_found`, with the same
 * message as an id that does not exist. Counts of children arrive as `Count`, rates as `Rate`,
 * already suppressed; an academy's safety counts are rates on a base, never a child.
 */

/** The most academies one comparison holds. */
export const COMPARE_MAX = 4;

export interface CompareColumn {
  academy: AcademyRef;
  initials: string;
  /** The areas it has a branch in, the main one first. */
  areaIds: readonly string[];
  sports: readonly SportKey[];
  athletes: Count | null;
  band: Band;
  score: number | null;
  /** `null` for an academy not scored yet (provisional or an applicant). */
  pillars: readonly PillarScore[] | null;
  /**
   * A pillar with too few answers is not scored and its weight is spread over the others: the
   * points of the pillars scored, the weight they add up to, and the score that makes.
   */
  spread?: { pillar: PillarScore["key"]; points: number; of: number; score: number };
  licence: {
    status: LicenceStatus;
    validTo?: IsoDate;
    /** Conditions as catalogue keys (`oversight.licenceCondition.*`). */
    conditions: readonly TextRef[];
  };
  staff: { verified: number; of: number; rate: Rate; inReview: number } | null;
  safety: {
    /** Sessions within the adult to child ratio, last 30 days. `null` where it is not reported live. */
    ratio: { rate: Rate; sessions: number; alertOpen: boolean } | null;
    /** Incidents signed off in time, 12 months; `tooFew` under the authority's base. */
    signedOff: Rate;
  };
  findings: {
    open: Partial<Record<FindingSeverity, number>>;
    /** Every open finding, all severities: the server adds it up. */
    openTotal: number;
    correctiveOverdue: number;
  };
  lastInspection: { date: IsoDate; kind: InspectionKind; findings: number } | null;
  nextInspection: { date: IsoDate; time: ClockTime; kind: InspectionKind } | null;
  family: { answers: number; families: number; needed: number } | null;
}

/** A standard that applies to some sports only: met, not met or not applicable, per academy. */
export interface CompareSportStandard {
  key: "pool_checks" | "apparatus_checks";
  sport: SportKey;
  /** By academy id. */
  status: Readonly<
    Record<
      string,
      {
        status: "met" | "not_met" | "not_applicable";
        note?: TextRef;
        on?: IsoDate;
        time?: ClockTime;
      }
    >
  >;
}

export interface CompareView {
  pack: { version: string };
  workedOutAt: string;
  columns: readonly CompareColumn[];
  sportStandards: readonly CompareSportStandard[];
  /** How many more academies the comparison takes. */
  room: number;
}

export interface CompareApi {
  /**
   * 1 to `COMPARE_MAX` academies, in the order asked, each once. `invalid_argument` for none or
   * for more than the comparison holds; `not_found` for an academy outside reach.
   */
  getCompare(query: { academyIds: readonly string[] }): Promise<CompareView>;
}
