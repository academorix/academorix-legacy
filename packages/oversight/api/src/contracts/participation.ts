import type {
  AcademyRef,
  LocalizedText,
  AgeBand,
  AsOf,
  Count,
  IsoDate,
  ReportsThrough,
  Rate,
  SportKey,
} from "./common";

/*
 * PARTICIPATION domain (boards CcParticipation and CcPathway): how many athletes train, by sport,
 * age band, gender and place, and the swimmers' pathway for a federation. Level B and C: counts of
 * children, always suppressed by the server.
 *
 * - Every count of children is a `Count`, every share a `Rate`. A cell under the profile's floor
 *   is never sent; where exactly one cell of a row or column is hidden, the next smallest is hidden
 *   with it. Totals are true. A screen prints what arrives.
 * - A filter that would show fewer than the floor is refused whole, with the filters that would
 *   fit: the server answers the last view it can show (`refused`), never a small group.
 * - An athlete in two sports counts once in totals.
 * - Reach and role come from the session: the places and the figures are cut to the official's
 *   reach before anything is counted. A nominated swimmer is only ever a reference
 *   (`ATH-•••• 2290`); the name is in the federation's registration system.
 */

export type ParticipationPeriod = "30d" | "term" | "year";

/** The order the server applies filters in; the first that would show a small group stops it. */
export const PARTICIPATION_FILTERS = ["sport", "scope", "reportsThrough", "gender", "age"] as const;
export type ParticipationFilterKey = (typeof PARTICIPATION_FILTERS)[number];

export interface ParticipationFilters {
  sport?: SportKey;
  /** An office id or an area id inside reach. */
  scope?: string;
  gender?: "girls" | "boys";
  age?: AgeBand;
  reportsThrough?: ReportsThrough;
}

export interface ParticipationQuery extends ParticipationFilters {
  period?: ParticipationPeriod;
}

/** A filter combination the server will not show, and what would fit. */
export interface ParticipationRefusal {
  reason: "group_too_small";
  /** What was asked. */
  asked: ParticipationFilters;
  /**
   * Ways to widen it so the group is big enough: clear one filter (`value` null), or take a
   * wider place (`value` is its office id).
   */
  widen: readonly { filter: ParticipationFilterKey; value: string | null }[];
}

export interface SportAgeRow {
  /** `null` is the "other sports" row. */
  sport: SportKey | null;
  /** One count for each band of `bands`. */
  cells: readonly Count[];
  total: Count;
}

export interface ParticipationKpis {
  active: Count;
  /** Change on the same month a year ago, in percent. `null` where it would name a small group. */
  activeChange: { pct: number; since: IsoDate } | null;
  /** `null` when the view is already one gender: the split would say nothing. */
  girls: { count: Count; share: Rate; boys: Count } | null;
  newRegistrations: Count;
  retention12: { rate: Rate; cohort: IsoDate };
  attendance: Rate;
}

export interface RetentionRow {
  areaId: string;
  joined: Count;
  after6: Rate;
  after12: Rate;
}

export interface ParticipationView {
  period: { key: ParticipationPeriod; from: IsoDate; to: IsoDate };
  asOf: AsOf;
  /** The filters as the server applied them (those before a refusal). */
  applied: ParticipationFilters;
  refused: ParticipationRefusal | null;
  /** The place the figures are for: how many academies, how many athletes. */
  place: { academies: number; athletes: Count };
  kpis: ParticipationKpis;
  bySportAge: {
    bands: readonly AgeBand[];
    rows: readonly SportAgeRow[];
    totals: readonly Count[];
    total: Count;
    /** What suppression did to the table: cells under the floor, and cells hidden with them. */
    suppression: { underFloor: number; secondary: number };
  };
  girlsShare: {
    national: Rate;
    bySport: readonly { sport: SportKey; share: Rate }[];
  };
  /** Active athletes by month, 24 months ending with the period's last month. */
  trend: readonly { month: IsoDate; all: Count; girls: Count | null }[];
  retention: {
    cohort: IsoDate;
    rows: readonly RetentionRow[];
    all: { joined: Count; after6: Rate; after12: Rate };
  };
  can: { export: boolean };
}

export type PathwayStage = "academy" | "academy_squad" | "regional_squad" | "national_squad";

export interface PathwayNomination {
  id: string;
  /** A masked reference, never a name. */
  athleteRef: string;
  academy: AcademyRef;
  ageBand: AgeBand;
  consent: { on: IsoDate };
  registration: { status: "registered"; on: IsoDate } | { status: "waiting" };
}

export interface PathwayView {
  sport: SportKey;
  /** The federation the pathway is for, and its own registration system (a link that leaves). */
  federation: LocalizedText;
  registrationUrl: string;
  period: { from: IsoDate; to: IsoDate };
  asOf: AsOf;
  kpis: {
    academies: { n: number; of: number };
    swimmers: Count;
    /** Change on last month, in percent. */
    swimmersChange: { pct: number } | null;
    coaches: { n: number; academies: number };
    licensedCoaches: { n: number; pct: number };
    nominated: { n: number; allWithConsent: boolean };
  };
  /** Swimmers at each stage, counted once at the highest. `next` is the share that moves on. */
  stages: readonly { stage: PathwayStage; swimmers: Count; next: Rate | null }[];
  squadBands: readonly AgeBand[];
  squads: readonly {
    stage: Exclude<PathwayStage, "academy">;
    cells: readonly Count[];
    total: Count;
  }[];
  squadSuppression: { underFloor: number; secondary: number };
  coachLevels: {
    total: number;
    levels: readonly {
      level: "level_3" | "level_2" | "level_1" | "none";
      n: number;
      pct: number;
    }[];
    standards: { meeting: number; of: number; count: number };
    per100: number;
  };
  academies: {
    items: readonly {
      academy: AcademyRef;
      areaId: string;
      place?: LocalizedText;
      /** The academy's athletes, for an academy that trains this sport only. */
      athletes: Count | null;
      nominations: "sent" | "none" | "held";
      held?: number;
    }[];
    /** The academies not listed, `null` when the official's reach is part of the jurisdiction. */
    more: { total: number; sent: number; none: number } | null;
  };
  nominations: {
    total: number;
    items: readonly PathwayNomination[];
    heldAtAcademy: number;
  };
}

export interface ParticipationApi {
  /**
   * Participation by sport, age band, gender and place, with the floor and secondary suppression
   * applied here. `not_found` for a `scope` outside reach; `invalid_argument` for an unknown
   * sport, age band or channel. A filter that would show a small group is `refused`, not an error.
   */
  getParticipation(query?: ParticipationQuery): Promise<ParticipationView>;
  /**
   * The pathway of one sport for its federation: counts of athletes at each stage, coaches,
   * and nominations by reference. Only swimming has a pathway; another sport answers
   * `failed_precondition` with reason `no_pathway`.
   */
  getPathway(query?: { sport?: SportKey }): Promise<PathwayView>;
}
