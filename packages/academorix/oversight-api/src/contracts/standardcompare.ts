import type { IsoDateTime, TextRef } from "./common";
import type { StandardPackCard, StandardRenewal, StandardVerifier } from "./standards";
import type { PillarScore } from "./entities";

/*
 * COMPARE VERSIONS (board CcStandards, the "Compare versions" button): two versions of the
 * authority's pack side by side, what changed in weight, gate, renewal, grace, measure and who
 * verifies it, standard by standard and pillar by pillar. A change is the draft's own: the version
 * in force is never edited. Every figure counts standards and points, never children and never
 * academies' people.
 *
 * The compare answers for every field of a standard that a version can differ in (the fields of
 * `PackChange`, plus weight and the reviewer): a draft change of the grace is a change here as
 * it is in the pack's own change list, so `changed` of the comparison always equals the number of
 * standards the draft's changes touch.
 */

/** The fields of a standard a version can differ in. */
export type StandardVersionField =
  | "weight"
  | "gate"
  | "renewal"
  | "grace"
  | "measure"
  | "verifiers";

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
  /**
   * Whether the grace period is kept or removed; `null` in a version, and in both, for a standard
   * that has no grace.
   */
  grace: VersionPair<"keep" | "none">;
  /** What the standard measures, as a catalogue sentence; `null` for a standard that has none. */
  measure: VersionPair<TextRef>;
  /** Who verifies the evidence (the assigned reviewer: `reviewer`, `inspector`, `licensing` …). */
  verifiers: VersionPair<readonly StandardVerifier[]>;
  /** The fields that differ between the two versions, in the order of `StandardVersionField`. */
  differs: readonly StandardVersionField[];
  /** At least one field differs between the two versions. */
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
