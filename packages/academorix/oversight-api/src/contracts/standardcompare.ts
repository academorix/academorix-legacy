import type { IsoDateTime } from "./common";
import type { StandardPackCard, StandardRenewal } from "./standards";
import type { PillarScore } from "./entities";

/*
 * COMPARE VERSIONS (board CcStandards, the "Compare versions" button): two versions of the
 * authority's pack side by side, what changed in weight, gate and renewal, standard by standard
 * and pillar by pillar. A change is the draft's own: the version in force is never edited. Every
 * figure counts standards and points, never children and never academies' people.
 */

type PillarKey = PillarScore["key"];

/** A value in each of the two versions; `null` where the version has no such standard. */
export interface VersionPair<T> {
  from: T | null;
  to: T | null;
}

export interface StandardVersionRow {
  /** The address of the standard's page. */
  standardId: string;
  key: string;
  titleKey: string;
  pillar: PillarKey;
  weight: VersionPair<number>;
  gate: VersionPair<boolean>;
  renewal: VersionPair<StandardRenewal>;
  /** Weight, gate or renewal differs between the two versions. */
  changed: boolean;
}

export interface PillarVersionRow {
  pillar: PillarKey;
  weight: VersionPair<number>;
  gates: VersionPair<number>;
  changed: boolean;
}

export interface StandardPackComparison {
  workedOutAt: IsoDateTime;
  from: StandardPackCard;
  to: StandardPackCard;
  totals: {
    standards: VersionPair<number>;
    gates: VersionPair<number>;
    points: VersionPair<number>;
  };
  pillars: readonly PillarVersionRow[];
  /** Every standard of either version, changed ones first. */
  rows: readonly StandardVersionRow[];
  changed: number;
  unchanged: number;
}

export interface StandardCompareQuery {
  /** A pack of this authority; the version in force when absent. */
  from?: string;
  /** A pack of this authority; the draft of the next version when absent. */
  to?: string;
}

export interface StandardCompareApi {
  /**
   * Two versions of the pack side by side. `not_found` for an id that is not a pack of this
   * authority; `invalid_argument` for the same pack twice or another authority's pack (it has no
   * pillars or points here). Needs the standards section.
   */
  compareStandardPacks(query?: StandardCompareQuery): Promise<StandardPackComparison>;
}
