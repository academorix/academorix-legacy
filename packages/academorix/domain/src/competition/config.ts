/**
 * What competition means per sport — read through `sport(key).competition`, never by
 * branching on a sport's name: which formats it plays, what a result looks like, how many
 * points a win / draw / loss earns, and how ties in a table are broken.
 */
import type { SportKey } from "../sports/sports";

export type CompetitionFormat = "league" | "cup" | "gala" | "tournament";

export const COMPETITION_FORMAT_LABEL: Readonly<Record<CompetitionFormat, string>> = {
  league: "League",
  cup: "Cup (knockout)",
  gala: "Gala / meet",
  tournament: "Tournament (groups)",
};

/**
 * Head-to-head: `score` = goals / points per side; `sets` = tennis-style sets.
 * Per competitor: `times` = swim / run times; `measure` = a distance or height in metres;
 * `judge_score` = a judged panel score (difficulty + execution).
 */
export type ResultShape = "score" | "sets" | "times" | "measure" | "judge_score";

export interface PointsRule {
  win: number;
  /** null = the sport has no draws (a level score must be decided). */
  draw: number | null;
  loss: number;
}

export type TieBreaker =
  | "points"
  | "wins"
  | "score_difference"
  | "score_for"
  | "head_to_head"
  | "sets_ratio"
  | "games_ratio"
  | "first_places";

export const TIE_BREAKER_LABEL: Readonly<Record<TieBreaker, string>> = {
  points: "Points",
  wins: "Wins",
  score_difference: "Difference",
  score_for: "Scored",
  head_to_head: "Head-to-head",
  sets_ratio: "Sets ratio",
  games_ratio: "Games ratio",
  first_places: "First places",
};

export interface CompetitionConfig {
  formats: readonly CompetitionFormat[];
  result: ResultShape;
  points: PointsRule;
  /** Applied in order after the first (the first is the primary sort). */
  tieBreakers: readonly TieBreaker[];
  /** Gala placing points, 1st place first (9-7-6-5-4-3-2-1). */
  placingPoints: readonly number[];
  /** Individual scorers are recorded ("Goals", "Points"); null = not for this sport. */
  scorerLabel: string | null;
  /** Table column abbreviations. */
  forLabel: string;
  againstLabel: string;
  /** Knockout ties may go to penalties / a shoot-out when level. */
  knockoutDecider: string | null;
}

export const COMPETITION_CONFIG = {
  football: {
    formats: ["league", "cup", "tournament"],
    result: "score",
    points: { win: 3, draw: 1, loss: 0 },
    tieBreakers: ["points", "score_difference", "score_for", "head_to_head"],
    placingPoints: [],
    scorerLabel: "Goals",
    forLabel: "GF",
    againstLabel: "GA",
    knockoutDecider: "Penalties",
  },
  basketball: {
    formats: ["league", "cup", "tournament"],
    result: "score",
    // FIBA: 2 for a win, 1 for a loss (0 only for a forfeit). No draws — overtime decides.
    points: { win: 2, draw: null, loss: 1 },
    tieBreakers: ["points", "head_to_head", "score_difference", "score_for"],
    placingPoints: [],
    scorerLabel: "Points",
    forLabel: "PF",
    againstLabel: "PA",
    knockoutDecider: null,
  },
  tennis: {
    formats: ["tournament", "cup", "league"],
    result: "sets",
    points: { win: 1, draw: null, loss: 0 },
    tieBreakers: ["wins", "head_to_head", "sets_ratio", "games_ratio"],
    placingPoints: [],
    scorerLabel: null,
    forLabel: "SW",
    againstLabel: "SL",
    knockoutDecider: null,
  },
  swimming: {
    formats: ["gala", "league"],
    result: "times",
    points: { win: 0, draw: null, loss: 0 },
    tieBreakers: ["points", "first_places"],
    placingPoints: [9, 7, 6, 5, 4, 3, 2, 1],
    scorerLabel: null,
    forLabel: "Pts",
    againstLabel: "",
    knockoutDecider: null,
  },
  karate: {
    formats: ["tournament", "cup"],
    result: "score",
    points: { win: 2, draw: 1, loss: 0 },
    tieBreakers: ["points", "wins", "score_difference"],
    placingPoints: [],
    scorerLabel: null,
    forLabel: "PF",
    againstLabel: "PA",
    knockoutDecider: "Hantei (judges' decision)",
  },
  volleyball: {
    formats: ["league", "cup", "tournament"],
    result: "sets",
    // Simplified FIVB: no draws; a 3-2 win is not split into 2 / 1 points yet.
    points: { win: 3, draw: null, loss: 0 },
    tieBreakers: ["points", "wins", "sets_ratio", "games_ratio"],
    placingPoints: [],
    scorerLabel: "Points",
    forLabel: "SW",
    againstLabel: "SL",
    knockoutDecider: null,
  },
  handball: {
    formats: ["league", "cup", "tournament"],
    result: "score",
    points: { win: 2, draw: 1, loss: 0 },
    tieBreakers: ["points", "head_to_head", "score_difference", "score_for"],
    placingPoints: [],
    scorerLabel: "Goals",
    forLabel: "GF",
    againstLabel: "GA",
    knockoutDecider: "7-metre throws",
  },
  padel: {
    formats: ["tournament", "cup", "league"],
    result: "sets",
    points: { win: 1, draw: null, loss: 0 },
    tieBreakers: ["wins", "head_to_head", "sets_ratio", "games_ratio"],
    placingPoints: [],
    scorerLabel: null,
    forLabel: "SW",
    againstLabel: "SL",
    knockoutDecider: null,
  },
  athletics: {
    formats: ["gala", "league"],
    result: "times",
    points: { win: 0, draw: null, loss: 0 },
    tieBreakers: ["points", "first_places"],
    placingPoints: [8, 7, 6, 5, 4, 3, 2, 1],
    scorerLabel: null,
    forLabel: "Pts",
    againstLabel: "",
    knockoutDecider: null,
  },
  gymnastics: {
    formats: ["gala"],
    result: "judge_score",
    points: { win: 0, draw: null, loss: 0 },
    tieBreakers: ["points", "first_places"],
    placingPoints: [9, 7, 6, 5, 4, 3, 2, 1],
    scorerLabel: null,
    forLabel: "Pts",
    againstLabel: "",
    knockoutDecider: null,
  },
  generic: {
    formats: ["league", "cup", "tournament"],
    result: "score",
    points: { win: 3, draw: 1, loss: 0 },
    tieBreakers: ["points", "score_difference", "score_for"],
    placingPoints: [],
    scorerLabel: null,
    forLabel: "F",
    againstLabel: "A",
    knockoutDecider: "Decider",
  },
} as const satisfies Record<SportKey, CompetitionConfig>;
