/**
 * One scoring strategy per `ScoringType` — validation, outcome, table points and competitor
 * ranking. Read it through `scoringStrategy(sport(key).scoring)`, never by sport name.
 *
 * Head-to-head types (GOALS, POINTS, SETS, BELT) produce a fixture result between two
 * sides; individual types (TIME, DISTANCE, HEIGHT, APPARATUS) produce one mark per
 * competitor per event, ranked into placings.
 */
import type { Id } from "../core/ids";
import type { ScoringType } from "../sports/sports";
import type { CompetitionConfig, CompetitionFormat, PointsRule, ResultShape } from "./config";
import {
  outcomeOf,
  placeByMark,
  validateResult,
  type FixtureResult,
  type Outcome,
  type Placed,
} from "./results";

/** One competitor's mark in one event: seconds, metres or a judged score; null = DQ / DNF / NM. */
export interface CompetitorMark {
  eventKey: string;
  entryId: Id<"competitionEntry">;
  athleteId: Id<"athlete"> | null;
  name: string;
  mark: number | null;
}

/** Table points a head-to-head result earns each side. */
export interface MatchPoints {
  /** Counted as a draw in the table. */
  draw: boolean;
  winner: "home" | "away" | null;
  home: number;
  away: number;
}

export interface ScoringStrategy {
  type: ScoringType;
  mode: "head_to_head" | "individual";
  /** The result shape this scoring records (must equal `sport(key).competition.result`). */
  result: ResultShape;
  /** Individual: which mark wins. null for head-to-head. */
  better: "lower" | "higher" | null;
  /** Why a fixture result can't be saved, or null. Individual types refuse fixture results. */
  validateResult(
    config: Pick<CompetitionConfig, "points" | "knockoutDecider">,
    format: CompetitionFormat,
    r: FixtureResult,
  ): string | null;
  /** Why a competitor mark can't be saved, or null. Head-to-head types refuse marks. */
  validateMark(mark: number | null): string | null;
  /** Who won a fixture; null for individual types. */
  outcome(r: FixtureResult): Outcome | null;
  /** Table points for a fixture result; null for individual types. */
  standingsPoints(r: FixtureResult, points: PointsRule): MatchPoints | null;
  /** Placings per event with placing points; empty for head-to-head types. */
  rankCompetitors<T extends CompetitorMark>(
    marks: readonly T[],
    placingPoints: readonly number[],
  ): (T & Placed)[];
}

/**
 * Table points for a head-to-head result. A level score decided by a decider counts as a
 * draw when the sport has draws; otherwise the decider's winner takes the win.
 */
export function headToHeadPoints(r: FixtureResult, pts: PointsRule): MatchPoints {
  const o = outcomeOf(r);
  const levelScore = r.kind === "score" && r.home === r.away;
  if (o === "draw" || (levelScore && pts.draw !== null))
    return { draw: true, winner: null, home: pts.draw ?? 0, away: pts.draw ?? 0 };
  return o === "home"
    ? { draw: false, winner: "home", home: pts.win, away: pts.loss }
    : { draw: false, winner: "away", home: pts.loss, away: pts.win };
}

/**
 * A judged score: the panel's execution marks averaged after dropping the highest and the
 * lowest (when four or more judges), plus difficulty. Rounded to three decimals.
 */
export function judgeScore(panel: readonly number[], difficulty = 0): number | null {
  if (panel.length === 0 || panel.some((m) => !Number.isFinite(m) || m < 0 || m > 10)) return null;
  if (!Number.isFinite(difficulty) || difficulty < 0) return null;
  const sorted = [...panel].sort((a, b) => a - b);
  const counted = sorted.length >= 4 ? sorted.slice(1, -1) : sorted;
  const execution = counted.reduce((a, b) => a + b, 0) / counted.length;
  return Math.round((difficulty + execution) * 1000) / 1000;
}

const MARK_LIMIT: Record<"times" | "measure" | "judge_score", { max: number; label: string }> = {
  times: { max: 24 * 3600, label: "A time is seconds above 0" },
  measure: { max: 1000, label: "A distance or height is metres above 0" },
  judge_score: { max: 30, label: "A judged score is 0 to 30" },
};

function headToHead(type: ScoringType, result: "score" | "sets"): ScoringStrategy {
  return {
    type,
    mode: "head_to_head",
    result,
    better: null,
    validateResult: (config, format, r) => validateResult({ ...config, result }, format, r),
    validateMark: () => "This sport records a result between two sides",
    outcome: outcomeOf,
    standingsPoints: headToHeadPoints,
    rankCompetitors: () => [],
  };
}

function individual(
  type: ScoringType,
  result: "times" | "measure" | "judge_score",
  better: "lower" | "higher",
): ScoringStrategy {
  const limit = MARK_LIMIT[result];
  return {
    type,
    mode: "individual",
    result,
    better,
    validateResult: (config, format, r) => validateResult({ ...config, result }, format, r),
    validateMark: (mark) => {
      if (mark === null) return null;
      if (!Number.isFinite(mark) || mark > limit.max) return limit.label;
      // A judged 0 is a real score; a time or a distance of 0 is not.
      if (result === "judge_score" ? mark < 0 : mark <= 0) return limit.label;
      return null;
    },
    outcome: () => null,
    standingsPoints: () => null,
    rankCompetitors: (marks, placingPoints) =>
      placeByMark(
        marks,
        (m) => m.mark,
        (m) => m.name,
        better,
        placingPoints,
      ),
  };
}

const STRATEGIES: Readonly<Record<ScoringType, ScoringStrategy>> = {
  GOALS: headToHead("GOALS", "score"),
  POINTS: headToHead("POINTS", "score"),
  SETS: headToHead("SETS", "sets"),
  // Bouts are scored on points with a judges' decision when level (see karate's config).
  BELT: headToHead("BELT", "score"),
  TIME: individual("TIME", "times", "lower"),
  DISTANCE: individual("DISTANCE", "measure", "higher"),
  HEIGHT: individual("HEIGHT", "measure", "higher"),
  APPARATUS: individual("APPARATUS", "judge_score", "higher"),
};

export function scoringStrategy(type: ScoringType): ScoringStrategy {
  return STRATEGIES[type];
}
