/**
 * Fixture results: scores (with a knockout decider), tennis sets, gala swims — validation,
 * outcomes and gala placings.
 */
import type { Id } from "../core/ids";
import type { CompetitionConfig, CompetitionFormat } from "./config";

export interface ScoreResult {
  kind: "score";
  home: number;
  away: number;
  /** A level knockout tie decided by penalties / shoot-out / judges. */
  decider: { home: number; away: number } | null;
}

export interface SetScore {
  home: number;
  away: number;
  /** Tie-break points, when the set went 7-6. */
  tiebreak?: { home: number; away: number } | null;
}

export interface SetsResult {
  kind: "sets";
  sets: readonly SetScore[];
}

export type FixtureResult = ScoreResult | SetsResult;

export interface Scorer {
  athleteId: Id<"athlete">;
  count: number;
}

/** One swim at a gala: ours (athleteId) or another club's (name only). */
export interface GalaSwim {
  eventKey: string;
  entryId: Id<"competitionEntry">;
  athleteId: Id<"athlete"> | null;
  swimmerName: string;
  /** Seconds; null = DQ / DNF. */
  timeS: number | null;
}

export type Outcome = "home" | "away" | "draw";

export function outcomeOf(r: FixtureResult): Outcome {
  if (r.kind === "sets") {
    const h = r.sets.filter((s) => s.home > s.away).length;
    const a = r.sets.filter((s) => s.away > s.home).length;
    return h > a ? "home" : a > h ? "away" : "draw";
  }
  if (r.home !== r.away) return r.home > r.away ? "home" : "away";
  if (r.decider && r.decider.home !== r.decider.away)
    return r.decider.home > r.decider.away ? "home" : "away";
  return "draw";
}

const isCount = (n: number) => Number.isInteger(n) && n >= 0 && n <= 999;

/** A tennis set is 6-x with a 2-game margin, or 7-5 / 7-6. */
export function validTennisSet(s: SetScore): boolean {
  const [w, l] = s.home > s.away ? [s.home, s.away] : [s.away, s.home];
  if (!isCount(s.home) || !isCount(s.away)) return false;
  if (w === 6 && l <= 4) return true;
  if (w === 7 && (l === 5 || l === 6)) return true;
  return false;
}

/**
 * Why a result can't be saved, or null. Knockout ties must produce a winner (by the
 * decider when level); sports without draws refuse a level score even in a league.
 */
export function validateResult(
  config: Pick<CompetitionConfig, "result" | "points" | "knockoutDecider">,
  format: CompetitionFormat,
  r: FixtureResult,
): string | null {
  if (config.result === "times") return "Gala results are recorded as swim times";
  if (config.result === "measure" || config.result === "judge_score")
    return "Results for this sport are recorded per competitor";
  if (r.kind !== config.result) return "This result doesn't match the sport";
  if (r.kind === "sets") {
    if (r.sets.length < 2 || r.sets.length > 5) return "Enter two to five sets";
    if (!r.sets.every(validTennisSet)) return "A set is 6-0 to 6-4, 7-5 or 7-6";
    const h = r.sets.filter((s) => s.home > s.away).length;
    const a = r.sets.length - h;
    // Best of three (juniors) or best of five: the winner takes 2 or 3 sets.
    const needed = Math.max(h, a) >= 3 ? 3 : 2;
    if (Math.max(h, a) !== needed || Math.min(h, a) >= needed)
      return "The sets don't add up to a winner";
    // No sets after the match was already won.
    let hh = 0;
    let aa = 0;
    for (const s of r.sets) {
      if (hh === needed || aa === needed) return "A set was entered after the match was won";
      if (s.home > s.away) hh++;
      else aa++;
    }
    return null;
  }
  if (!isCount(r.home) || !isCount(r.away)) return "Scores are whole numbers from 0";
  const level = r.home === r.away;
  const knockout = format === "cup";
  if (level && (knockout || config.points.draw === null)) {
    if (!config.knockoutDecider && config.points.draw === null)
      return "This sport has no draws — enter the final score after overtime";
    if (!r.decider)
      return `A level ${knockout ? "tie" : "game"} needs a winner (${config.knockoutDecider ?? "decider"})`;
    if (!isCount(r.decider.home) || !isCount(r.decider.away) || r.decider.home === r.decider.away)
      return `The ${config.knockoutDecider?.toLowerCase() ?? "decider"} must have a winner`;
  }
  if (!level && r.decider) return "Only a level score goes to a decider";
  return null;
}

/** Scorers can't add up to more than the team scored. */
export function validateScorers(scorers: readonly Scorer[], teamScore: number): string | null {
  if (scorers.some((s) => !Number.isInteger(s.count) || s.count < 1))
    return "Each scorer needs at least 1";
  const ids = new Set(scorers.map((s) => s.athleteId));
  if (ids.size !== scorers.length) return "List each scorer once";
  const total = scorers.reduce((n, s) => n + s.count, 0);
  if (total > teamScore) return `Scorers add up to ${total} but the team scored ${teamScore}`;
  return null;
}

export interface Placed {
  /** 1-based; ties share a place. null for DQ / DNF / no mark. */
  place: number | null;
  points: number;
}

/**
 * Placings per event by mark. Equal marks share a place and split the points of the places
 * they cover; a null mark scores nothing.
 * shortcut: equal heights share a place (no countback on failed attempts); add the
 * attempts record when athletics competitions go live.
 */
export function placeByMark<T extends { eventKey: string }>(
  items: readonly T[],
  markOf: (t: T) => number | null,
  nameOf: (t: T) => string,
  better: "lower" | "higher",
  placingPoints: readonly number[],
): (T & Placed)[] {
  const byEvent = new Map<string, T[]>();
  for (const s of items) byEvent.set(s.eventKey, [...(byEvent.get(s.eventKey) ?? []), s]);
  const sign = better === "lower" ? 1 : -1;
  const out: (T & Placed)[] = [];
  for (const list of byEvent.values()) {
    const marked = list
      .filter((s) => markOf(s) !== null)
      .sort((a, b) => sign * (markOf(a)! - markOf(b)!) || nameOf(a).localeCompare(nameOf(b)));
    let i = 0;
    while (i < marked.length) {
      let j = i;
      while (j + 1 < marked.length && markOf(marked[j + 1]!) === markOf(marked[i]!)) j++;
      const shared = placingPoints.slice(i, j + 1).reduce((a, b) => a + b, 0);
      const each = Math.round((shared / (j - i + 1)) * 10) / 10;
      for (let k = i; k <= j; k++) out.push({ ...marked[k]!, place: i + 1, points: each });
      i = j + 1;
    }
    for (const s of list.filter((x) => markOf(x) === null))
      out.push({ ...s, place: null, points: 0 });
  }
  return out;
}

export interface GalaPlacing extends GalaSwim, Placed {}

/** Placings per event by time (fastest first) — the TIME strategy over gala swims. */
export function galaPlacings(
  swims: readonly GalaSwim[],
  placingPoints: readonly number[],
): GalaPlacing[] {
  return placeByMark(
    swims,
    (s) => s.timeS,
    (s) => s.swimmerName,
    "lower",
    placingPoints,
  );
}

/** Gala event keys → labels: "50_free" → "50m Freestyle". */
export const GALA_EVENTS: Readonly<Record<string, { label: string; testKey: string | null }>> = {
  "50_free": { label: "50m Freestyle", testKey: "swim_50_free" },
  "50_back": { label: "50m Backstroke", testKey: "swim_50_back" },
  "50_breast": { label: "50m Breaststroke", testKey: "swim_50_breast" },
  "50_fly": { label: "50m Butterfly", testKey: "swim_50_fly" },
  "100_free": { label: "100m Freestyle", testKey: "swim_100_free" },
};
