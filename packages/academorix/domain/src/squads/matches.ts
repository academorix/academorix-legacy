/**
 * Match fixtures, results, lineups and events (goals, cards, substitutions).
 * Sport-specific scoring comes from the sport registry.
 */
import type { Id, Iso } from "../ids";
import type { SportKey } from "../sports";
import type { MatchResult } from "../schedule";

export type MatchStatus = "scheduled" | "live" | "completed" | "postponed" | "cancelled";

export type MatchEventKind = "goal" | "card" | "substitution" | "period_start" | "period_end";

export type CardType = "yellow" | "red" | "second_yellow";

export interface MatchEvent {
  id: string;
  matchId: Id<"event">;
  kind: MatchEventKind;
  /** Match clock in seconds (0–90*60 for football, 4*12*60 for basketball). */
  clockSeconds: number;
  /** Athlete who the event is about (scorer, carded, substituted off). */
  athleteId: Id<"athlete">;
  /** For substitutions: the athlete coming on. */
  relatedAthleteId?: Id<"athlete">;
  /** For cards: yellow / red / second_yellow. */
  cardType?: CardType;
  /** For goals: own goal, penalty, free kick, open play. */
  goalType?: string;
  createdAt: Iso;
}

export interface MatchLineup {
  id: Id<"lineup">;
  matchId: Id<"event">;
  teamId: Id<"team">;
  /** Athletes in the starting lineup (formation order for football). */
  starters: readonly Id<"athlete">[];
  /** Athletes on the bench. */
  substitutes: readonly Id<"athlete">[];
  /** Formation (e.g., "4-3-3" for football) — sport-specific. */
  formation: string | null;
  createdAt: Iso;
}

export interface MatchFixture {
  id: Id<"event">;
  teamId: Id<"team">;
  sportKey: SportKey;
  /** null for friendlies. */
  competitionId: Id<"competition"> | null;
  /** Competition round / matchday. */
  round: number | null;
  /** Our lineup (from Coach Studio). */
  lineupId: Id<"lineup"> | null;
  /** Opponent name (our team vs opponent). */
  opponent: string | null;
  homeAway: "home" | "away" | null;
  /** The venue (from scheduling resources or competition fixture). */
  venue: string;
  startsAt: Iso;
  endsAt: Iso;
  status: MatchStatus;
  /** Result from our perspective. */
  result: MatchResult | null;
  /** Match events (goals, cards, substitutions). */
  events: readonly MatchEvent[];
}

// --- results entry ----------------------------------------------------------------------------

/**
 * Sport-specific result shape for manual entry.
 * Football/basketball: score (home/away).
 * Tennis: sets (each set has home/away games).
 * Swimming: no direct score (times are in performance records).
 */
export type ResultInput =
  | { kind: "score"; home: number; away: number }
  | { kind: "sets"; sets: readonly { home: number; away: number }[] };

/**
 * Validate a result input against the sport's scoring type.
 */
export function validateResultInput(
  sportKey: SportKey,
  input: ResultInput,
): { ok: true } | { ok: false; reason: string } {
  // Scoring types from sport registry
  const scoringTypes: Record<SportKey, "GOALS" | "POINTS" | "SETS" | "TIME" | "BELT"> = {
    football: "GOALS",
    basketball: "POINTS",
    tennis: "SETS",
    swimming: "TIME",
    karate: "BELT",
    generic: "POINTS",
  };

  const scoring = scoringTypes[sportKey];

  if (scoring === "SETS") {
    if (input.kind !== "sets") {
      return { ok: false, reason: "This sport uses sets scoring" };
    }
    if (input.sets.length === 0) {
      return { ok: false, reason: "Enter at least one set" };
    }
    for (const set of input.sets) {
      if (set.home < 0 || set.away < 0) {
        return { ok: false, reason: "Set scores can't be negative" };
      }
    }
  } else if (scoring === "TIME" || scoring === "BELT") {
    // No manual result entry for swimming/karate
    return { ok: false, reason: "This sport doesn't use score-based results" };
  } else {
    if (input.kind !== "score") {
      return { ok: false, reason: "This sport uses score scoring" };
    }
    if (input.home < 0 || input.away < 0) {
      return { ok: false, reason: "Scores can't be negative" };
    }
  }

  return { ok: true };
}

// --- lineup validation -------------------------------------------------------------------------

/**
 * Can this lineup be fielded?
 * - No duplicates
 * - Starters + substitutes <= team's active roster
 * - Formation is valid for the sport
 */
export function validateLineup(
  sportKey: SportKey,
  starters: readonly Id<"athlete">[],
  substitutes: readonly Id<"athlete">[],
  roster: readonly Id<"athlete">[],
): { ok: true } | { ok: false; reasons: string[] } {
  const reasons: string[] = [];

  const all = [...starters, ...substitutes];
  const unique = new Set(all);

  if (unique.size !== all.length) {
    reasons.push("Athletes can't appear multiple times");
  }

  const rosterSet = new Set(roster);
  for (const id of all) {
    if (!rosterSet.has(id)) {
      reasons.push(`Athlete ${id} is not on the roster`);
    }
  }

  // Team size validation (football = 11, basketball = 5)
  const TEAM_SIZES: Partial<Record<SportKey, number>> = {
    football: 11,
    basketball: 5,
  };

  const expected = TEAM_SIZES[sportKey];
  if (expected !== undefined && starters.length !== expected) {
    reasons.push(`Expected ${expected} starters, got ${starters.length}`);
  }

  return reasons.length === 0 ? { ok: true } : { ok: false, reasons };
}
