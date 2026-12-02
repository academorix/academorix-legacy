import {
  sport,
  type CompetitionFormat,
  type IntensityLevel,
  type PlanPhase,
  type SpecialCardKind,
  type SportConfig,
  type SwimZone,
  type Terminology,
  type Tier,
  type TieBreaker,
} from "@academorix/domain";

import type { AcademorixMessageKey, T } from "../types/message.type";

/*
 * Catalog keys for the English-only label tables and strings that `@academorix/domain` (and the
 * API's server-composed views) hand to the screens. The domain package also serves the web
 * console, so it stays untouched: mobile maps each table by its enum to a catalog key and
 * renders `t(KEY[x])`.
 */

/** Weekday (0 = Sunday) -> short name key. */
const WEEKDAY_SHORT_KEYS: readonly AcademorixMessageKey[] = [
  "mobile.labels.weekday.sunShort",
  "mobile.labels.weekday.monShort",
  "mobile.labels.weekday.tueShort",
  "mobile.labels.weekday.wedShort",
  "mobile.labels.weekday.thuShort",
  "mobile.labels.weekday.friShort",
  "mobile.labels.weekday.satShort",
];

// --- label tables (enum -> key) -------------------------------------------------------

export const COMPETITION_FORMAT_KEY: Record<CompetitionFormat, AcademorixMessageKey> = {
  league: "mobile.domain.competitionFormat.league",
  cup: "mobile.domain.competitionFormat.cup",
  gala: "mobile.domain.competitionFormat.gala",
  tournament: "mobile.domain.competitionFormat.tournament",
};

export const PLAN_PHASE_KEY: Record<PlanPhase, AcademorixMessageKey> = {
  warm_up: "mobile.domain.planPhase.warm_up",
  drill: "mobile.domain.planPhase.drill",
  game: "mobile.domain.planPhase.game",
  cool_down: "mobile.domain.planPhase.cool_down",
};

export const INTENSITY_KEY: Record<IntensityLevel, AcademorixMessageKey> = {
  1: "mobile.domain.intensity.1",
  2: "mobile.domain.intensity.2",
  3: "mobile.domain.intensity.3",
  4: "mobile.domain.intensity.4",
  5: "mobile.domain.intensity.5",
};

export const SWIM_ZONE_KEY: Record<SwimZone, AcademorixMessageKey> = {
  REC: "mobile.domain.swimZone.REC",
  EN1: "mobile.domain.swimZone.EN1",
  EN2: "mobile.domain.swimZone.EN2",
  EN3: "mobile.domain.swimZone.EN3",
  SP1: "mobile.domain.swimZone.SP1",
  SP2: "mobile.domain.swimZone.SP2",
  SP3: "mobile.domain.swimZone.SP3",
};

export const SPECIAL_CARD_KEY: Record<SpecialCardKind, AcademorixMessageKey> = {
  player_of_match: "mobile.domain.specialCard.player_of_match",
  most_improved: "mobile.domain.specialCard.most_improved",
  tournament: "mobile.domain.specialCard.tournament",
  graduate: "mobile.domain.specialCard.graduate",
};

export const SPECIAL_PROMPT_KEY: Record<SpecialCardKind, AcademorixMessageKey> = {
  player_of_match: "mobile.domain.specialPrompt.player_of_match",
  most_improved: "mobile.domain.specialPrompt.most_improved",
  tournament: "mobile.domain.specialPrompt.tournament",
  graduate: "mobile.domain.specialPrompt.graduate",
};

/** The player card's tier word (the domain says "Elite" for `diamond`). */
export const PLAYER_TIER_KEY: Record<Tier, AcademorixMessageKey> = {
  bronze: "mobile.domain.playerTier.bronze",
  silver: "mobile.domain.playerTier.silver",
  gold: "mobile.domain.playerTier.gold",
  diamond: "mobile.domain.playerTier.diamond",
};

export const TIE_BREAKER_KEY: Record<TieBreaker, AcademorixMessageKey> = {
  points: "mobile.domain.tieBreaker.points",
  wins: "mobile.domain.tieBreaker.wins",
  score_difference: "mobile.domain.tieBreaker.score_difference",
  score_for: "mobile.domain.tieBreaker.score_for",
  head_to_head: "mobile.domain.tieBreaker.head_to_head",
  sets_ratio: "mobile.domain.tieBreaker.sets_ratio",
  games_ratio: "mobile.domain.tieBreaker.games_ratio",
  first_places: "mobile.domain.tieBreaker.first_places",
};

/** Coach Studio set-piece names, by the set piece's key (`StudioConfig.setPieces`). */
const SET_PIECE_KEYS: Readonly<Record<string, AcademorixMessageKey>> = {
  corner_left: "mobile.studio.setPiece.corner_left",
  corner_right: "mobile.studio.setPiece.corner_right",
  free_kick: "mobile.studio.setPiece.free_kick",
  penalty: "mobile.studio.setPiece.penalty",
  throw_in: "mobile.studio.setPiece.throw_in",
  kick_off: "mobile.studio.setPiece.kick_off",
  blob: "mobile.studio.setPiece.blob",
  slob: "mobile.studio.setPiece.slob",
  jump_ball: "mobile.studio.setPiece.jump_ball",
  free_throw: "mobile.studio.setPiece.free_throw",
  serve_deuce: "mobile.studio.setPiece.serve_deuce",
  serve_ad: "mobile.studio.setPiece.serve_ad",
  return: "mobile.studio.setPiece.return",
};

/** A set piece's name in the user's language; an unknown (new) one falls back to the domain's. */
export function setPieceLabel(t: T, key: string, fallback: string): string {
  const k = SET_PIECE_KEYS[key];
  return k ? t(k) : fallback;
}

// --- sport names and terminology ------------------------------------------------------

const TERM_FIELDS = [
  "event",
  "events",
  "training",
  "venue",
  "score",
  "mvp",
  "squad",
  "position",
] as const satisfies readonly (keyof Terminology)[];

const termKey = (sportKey: string, field: keyof Terminology) =>
  `mobile.sport.terms.${sportKey}.${field}` as AcademorixMessageKey;
const sportNameKey = (sportKey: string) => `mobile.sport.name.${sportKey}` as AcademorixMessageKey;

/** The sport's display name ("Football") in the user's language. */
export function sportNameOf(t: T, sportKey: string | null | undefined): string {
  return t(sportNameKey(sport(sportKey).key));
}

/**
 * The sport's vocabulary in the user's language. Words that still equal the built-in English
 * for that sport are translated from the catalog; a word the academy changed (a tenant sport
 * overlay) is the academy's own wording and is kept as written.
 */
export function termsOf(
  t: T,
  sportKey: string | null | undefined,
  terms?: Terminology,
): Terminology {
  const cfg = sport(sportKey);
  const actual = terms ?? cfg.terminology;
  const out = { ...actual };
  for (const f of TERM_FIELDS)
    if (actual[f] === cfg.terminology[f]) out[f] = t(termKey(cfg.key, f));
  return out;
}

/** `sport(key)` with the display name and the vocabulary localised (a drop-in for screens). */
export function localizedSport(t: T, sportKey: string | null | undefined): SportConfig {
  const cfg = sport(sportKey);
  return { ...cfg, name: sportNameOf(t, cfg.key), terminology: termsOf(t, cfg.key) };
}

/** "Mon–Thu 17:00–21:00" in the user's language (the domain's `describePeak` is English). */
export function describePeakT(
  t: T,
  w: { weekdays: readonly number[]; from: string; to: string },
): string {
  const day = (d: number) => t(WEEKDAY_SHORT_KEYS[d]!);
  const days = [...w.weekdays].sort();
  const contiguous = days.every((d, i) => i === 0 || d === days[i - 1]! + 1);
  const label =
    contiguous && days.length > 2
      ? `${day(days[0]!)}–${day(days[days.length - 1]!)}`
      : days.map(day).join(", ");
  return t("mobile.domain.peak", { days: label, from: w.from, to: w.to });
}

// --- durations and sizes --------------------------------------------------------------

/** "1h 30m" / "1h" / "45m" in the user's language (the domain's `formatMinutes` is English). */
export function formatMinutesT(t: T, minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h && m) return t("mobile.labels.countdown.hm", { h, m });
  if (h) return t("mobile.domain.duration.h", { h });
  return t("mobile.labels.countdown.m", { m });
}

/** "2.4 MB" / "830 KB" in the user's language. */
export function formatFileSizeT(t: T, bytes: number): string {
  if (bytes >= 1024 * 1024)
    return t("mobile.domain.fileSize.mb", { n: (bytes / (1024 * 1024)).toFixed(1) });
  return t("mobile.domain.fileSize.kb", { n: Math.max(1, Math.round(bytes / 1024)) });
}

// --- server-composed competition strings ---------------------------------------------

const DECIDER_KEYS: Readonly<Record<string, AcademorixMessageKey>> = {
  Penalties: "mobile.domain.decider.penalties",
  "Hantei (judges' decision)": "mobile.domain.decider.hantei",
  Decider: "mobile.domain.decider.decider",
};

const SCORER_KEYS: Readonly<Record<string, AcademorixMessageKey>> = {
  Goals: "mobile.domain.scorer.goals",
  Points: "mobile.domain.scorer.points",
};

/** A knockout decider ("Penalties") in the user's language; unknown wording stays as given. */
export function deciderLabel(t: T, raw: string): string {
  const k = DECIDER_KEYS[raw];
  return k ? t(k) : raw;
}

/** The scorer heading ("Goals" / "Points") in the user's language. */
export function scorerLabel(t: T, raw: string): string {
  const k = SCORER_KEYS[raw];
  return k ? t(k) : raw;
}

const TIE_BREAKER_BY_ENGLISH: Readonly<Record<string, AcademorixMessageKey>> = {
  Points: TIE_BREAKER_KEY.points,
  Wins: TIE_BREAKER_KEY.wins,
  Difference: TIE_BREAKER_KEY.score_difference,
  Scored: TIE_BREAKER_KEY.score_for,
  "Head-to-head": TIE_BREAKER_KEY.head_to_head,
  "Sets ratio": TIE_BREAKER_KEY.sets_ratio,
  "Games ratio": TIE_BREAKER_KEY.games_ratio,
  "First places": TIE_BREAKER_KEY.first_places,
};

/** A tie-breaker name the server composed ("Head-to-head"), in the user's language. */
export function tieBreakerLabel(t: T, raw: string): string {
  const k = TIE_BREAKER_BY_ENGLISH[raw];
  return k ? t(k) : raw;
}

/** A round heading ("Final", "Matchday 3", "Round of 16") in the user's language. */
export function roundLabel(t: T, raw: string): string {
  switch (raw) {
    case "Final":
      return t("mobile.domain.round.final");
    case "Semi-finals":
      return t("mobile.domain.round.semi");
    case "Quarter-finals":
      return t("mobile.domain.round.quarter");
    case "Gala":
      return t("mobile.domain.round.gala");
  }
  const n = /^(Matchday|Session|Round of) (\d+)$/.exec(raw);
  if (!n) return raw;
  const key =
    n[1] === "Matchday"
      ? "mobile.domain.round.matchday"
      : n[1] === "Session"
        ? "mobile.domain.round.session"
        : "mobile.domain.round.of";
  return t(key, { n: Number(n[2]) });
}

/** The competition's points rule sentence ("Win 3 · Draw 1 · Loss 0"), in the user's language. */
export function pointsRuleLabel(t: T, raw: string): string {
  if (raw === "Knockout — the winner goes through") return t("mobile.domain.rules.knockout");
  const placings = /^Placings score (.+)$/.exec(raw);
  if (placings) return t("mobile.domain.rules.placings", { list: placings[1]! });
  const wdl = /^Win (\d+) · Draw (\d+) · Loss (\d+)$/.exec(raw);
  if (wdl)
    return t("mobile.domain.rules.winDrawLoss", {
      win: Number(wdl[1]),
      draw: Number(wdl[2]),
      loss: Number(wdl[3]),
    });
  const nd = /^Win (\d+) · no draws · Loss (\d+)$/.exec(raw);
  if (nd)
    return t("mobile.domain.rules.winNoDrawLoss", { win: Number(nd[1]), loss: Number(nd[2]) });
  return raw;
}
