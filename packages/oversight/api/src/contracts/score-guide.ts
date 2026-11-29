import type { AcademyRef, Band, IsoDate, LicenceStatus, LocalizedText } from "./common";
import type { PillarScore } from "./entities";
import type { ScoreMonth, StandardKey } from "./academies";

/*
 * SCORE GUIDE (boards CcScoreMap, CcScoreMapP1, CcScoreMapP2): how the scorecard works, drawn
 * on one academy's numbers. The pack's pillars, weights, standards and gates are the server's;
 * the worked examples (a rate, a pillar, the total, a pillar with too few answers, a failed gate
 * over a good score) are sample numbers the server sends as examples, never recomputed by a
 * screen. Counts of children are not part of it: a participation indicator is named only to say
 * it stays out of the score. An academy outside reach is `not_found`.
 */

export interface ScoreGuidePillar {
  key: PillarScore["key"];
  weight: number;
  standards: readonly { key: StandardKey; gate: boolean }[];
  /** Points the example academy earned, `null` when it is not scored. */
  points: number | null;
}

export interface ScoreGuideBand {
  band: Exclude<Band, "none">;
  /** The lowest score of the band, absent for the bands that are not set by a score. */
  from?: number;
  to?: number;
  academies: number;
}

export interface ScoreGuide {
  pack: {
    version: string;
    inForceFrom: IsoDate;
    name: LocalizedText;
    standards: number;
    gates: number;
  };
  /** The academy the numbers are worked on. */
  academy: {
    ref: AcademyRef;
    band: Band;
    score: number | null;
    licence: { status: LicenceStatus; validTo?: IsoDate; number: string };
    sports: readonly string[];
    areaIds: readonly string[];
    lastInspection?: { date: IsoDate; findings: number };
  };
  pillars: readonly ScoreGuidePillar[];
  gates: {
    standards: readonly StandardKey[];
    /** An academy whose band is set by a failed gate, when one is in reach. */
    failed: { academy: AcademyRef; found: IsoDate; score: number; until?: IsoDate } | null;
  };
  bands: readonly ScoreGuideBand[];
  /** The computation, step by step, with the example academy's numbers. */
  computation: {
    rate: {
      standard: StandardKey;
      met: number;
      of: number;
      pct: number;
      floor: number;
      target: number;
      ratio: number;
      weight: number;
      points: number;
    };
    pillar: {
      key: PillarScore["key"];
      parts: readonly { standard: StandardKey; points: number }[];
      total: number;
      weight: number;
    };
    total: { exact: number; shown: number };
  };
  history: readonly ScoreMonth[];
  verified: {
    academy: AcademyRef;
    selfDeclaredItems: number;
    worth: number;
    examples: readonly {
      standard: StandardKey;
      state: "self_declared" | "verified";
      points: number;
      on: IsoDate;
    }[];
  };
  publication: {
    afterDays: number;
    reviewDays: number;
    window: { from: IsoDate; to: IsoDate; quarterTo: IsoDate };
    publicFrom: IsoDate;
    firstScoreExample: { academy: AcademyRef; on: IsoDate } | null;
  };
  hardCases: {
    tooFew: {
      academy: AcademyRef;
      answers: number;
      needed: number;
      pillars: readonly { key: PillarScore["key"]; points: number | null; weight: number }[];
      points: number;
      of: number;
      score: number;
    };
    gateOverScore: { score: number; band: Band; lapsedOn: IsoDate; standard: StandardKey };
  };
}

export interface ScoreGuideApi {
  /** The guide on one academy's numbers (default: the first scored academy in reach). */
  getScoreGuide(query?: { academyId?: string }): Promise<ScoreGuide>;
}
