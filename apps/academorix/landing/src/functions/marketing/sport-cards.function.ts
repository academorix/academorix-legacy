/**
 * Player-card demo data per sport, for the marketing previews.
 *
 * The card *shape* — layout, stat keys and abbreviations, pictogram, surface pattern, tier
 * labels — comes from the shared registry: `CARD_CONFIGS` (`SportConfig.card`)
 * and `TIER_LABEL` in `@academorix/domain`, swim-time formatting from `formatSwimTime`, and the
 * pattern drawings from `@academorix/brand/sport-patterns` (see `sport-pattern.tsx`). This file
 * keeps only the illustrative demo values (athlete, season, numbers).
 *
 * Labels come from `sport(key).attributeSet`. Every sport here is in the registry (row 2.66
 * promoted gymnastics and athletics), so each is flagged `inRegistry: true`.
 *
 * Every athlete here is invented. Cards show a first name only, never a school or location
 * (the sharing rule for minors).
 */
import {
  CARD_CONFIGS,
  SPORTS,
  overallRating,
  ratingTier,
  sport,
  type CardLayout,
  type SportCardConfig,
  type SportKey,
  type Tier,
} from "@academorix/domain";
import type { PictogramName } from "@academorix/brand/pictograms";

import { DEFAULT_LOCALE, type Locale } from "../i18n/locale.function";

import type { PatternKey } from "#constants/marketing/content/schema/index";
import { siteTerminology } from "./sport-terms.function";

export { TIER_LABEL, formatSwimTime, type CardLayout } from "@academorix/domain";

interface CardBase {
  slug: string;
  name: string;
  layout: CardLayout;
  pictogram: PictogramName;
  pattern: PatternKey;
  /** False for roadmap previews (sport not yet coded in the registry). */
  inRegistry: boolean;
  athlete: { firstName: string; group: string };
  season: string;
}

export interface Stat {
  key: string;
  abbr: string;
  label: string;
  value: number;
}

export interface RatingCard extends CardBase {
  layout: "rating";
  overall: number;
  tier: Tier;
  position: string;
  stats: Stat[];
  /** Rise since last assessment, shown as "+n". */
  delta: number;
}

export interface LaneCard extends CardBase {
  layout: "lane";
  headline: { event: string; time: number; improvement: number };
  pbs: { event: string; time: number; previous: number }[];
  points: number;
  lane: number;
}

export interface LadderCard extends CardBase {
  layout: "ladder";
  rating: number;
  tier: Tier;
  rank: number;
  of: number;
  plays: string;
  stats: Stat[];
  recent: ("W" | "L")[];
}

export interface StatLineCard extends CardBase {
  layout: "statLine";
  overall: number;
  tier: Tier;
  position: string;
  line: { abbr: string; label: string; value: string }[];
  skills: Stat[];
}

export interface BeltCard extends CardBase {
  layout: "belt";
  belt: string;
  /** CSS colour for the belt band (belt colours are content, not brand colours). */
  beltColor: string;
  stripes: number;
  maxStripes: number;
  techniques: Stat[];
  nextGrading: string;
  passed: number;
  total: number;
}

export interface LevelCard extends CardBase {
  layout: "level";
  level: number;
  of: number;
  apparatus: { label: string; passed: number; total: number }[];
}

export interface PbBoardCard extends CardBase {
  layout: "pbBoard";
  events: { event: string; pb: string; seasonBest: string; improved: boolean }[];
  best: string;
}

export type SportCard =
  | RatingCard
  | LaneCard
  | LadderCard
  | StatLineCard
  | BeltCard
  | LevelCard
  | PbBoardCard;

/** Layout, pictogram and pattern from the shared card config. */
function visual<L extends CardLayout>(card: SportCardConfig, layout: L) {
  return {
    layout,
    pictogram: card.pictogram as PictogramName,
    pattern: card.pattern as PatternKey,
  };
}

/** Rating stats for a registry sport: abbreviations from its card config, labels from its attribute set. */
function ratedStats(key: SportKey, values: Record<string, number>): Stat[] {
  const attributes = sport(key).attributeSet.attributes;
  return CARD_CONFIGS[key].stats
    .filter((s) => s.source === "attribute")
    .map((s) => ({
      key: s.key,
      abbr: s.abbr,
      label: attributes.find((a) => a.key === s.key)?.label ?? s.label ?? s.key,
      value: values[s.key] ?? 50,
    }));
}

function rated(key: SportKey, values: Record<string, number>) {
  const overall = overallRating(key, values) ?? 0;
  return { overall, tier: ratingTier(overall), stats: ratedStats(key, values) };
}

/** Swim events from the card config (labels from the registry), with illustrative times in seconds. */
function swimPbs(values: Record<string, [number, number]>) {
  const attributes = SPORTS.swimming.attributeSet.attributes;
  return CARD_CONFIGS.swimming.stats.map((s) => ({
    event: attributes.find((a) => a.key === s.key)?.label ?? s.label ?? s.abbr,
    time: values[s.key]?.[0] ?? 0,
    previous: values[s.key]?.[1] ?? 0,
  }));
}

/** Gymnastics apparatus from the registry card config, with illustrative passes. */
function apparatus(passed: Record<string, number>) {
  return CARD_CONFIGS.gymnastics.stats.map((s) => ({
    label: s.label ?? s.abbr,
    passed: passed[s.key] ?? 0,
    total: s.total ?? 0,
  }));
}

/** Athletics events from the registry card config, with illustrative bests. */
function pbEvents(values: Record<string, { pb: string; seasonBest: string; improved: boolean }>) {
  return CARD_CONFIGS.athletics.stats
    .filter((s) => values[s.key])
    .map((s) => ({ event: s.label ?? s.abbr, ...values[s.key]! }));
}

const football = rated("football", { pac: 84, sho: 77, pas: 80, dri: 83, def: 52, phy: 71 });
const tennis = rated("tennis", { serve: 74, forehand: 79, backhand: 68, volley: 61, movement: 76 });
const basketball = rated("basketball", {
  shooting: 78,
  handling: 81,
  passing: 75,
  defense: 66,
  rebounding: 58,
});
const karate = rated("karate", { kihon: 82, kata: 77, kumite: 69 });
const generic = rated("generic", { skill: 71, effort: 88, teamwork: 80 });

/** Demo values for the basketball stat line, keyed like `CARD_CONFIGS.basketball.line`. */
const BASKETBALL_LINE: Record<string, string> = {
  pts: "14.2",
  reb: "4.1",
  ast: "6.8",
  fgPct: "46",
};

export const SPORT_CARDS: readonly SportCard[] = [
  {
    slug: "football",
    name: SPORTS.football.name,
    ...visual(CARD_CONFIGS.football, "rating"),
    inRegistry: true,
    athlete: { firstName: "Omar", group: "U12 Squad" },
    season: "Term 2",
    position: "MID",
    delta: 3,
    ...football,
  },
  {
    slug: "swimming",
    name: SPORTS.swimming.name,
    ...visual(CARD_CONFIGS.swimming, "lane"),
    inRegistry: true,
    athlete: { firstName: "Lina", group: "Junior Squad" },
    season: "Short course",
    headline: { event: "50m Freestyle", time: 31.42, improvement: 1.18 },
    pbs: swimPbs({
      free50: [31.42, 32.6],
      back50: [36.05, 36.4],
      breast50: [41.9, 43.12],
      fly50: [35.77, 35.77],
    }),
    points: 412,
    lane: 4,
  },
  {
    slug: "tennis",
    name: SPORTS.tennis.name,
    ...visual(CARD_CONFIGS.tennis, "ladder"),
    inRegistry: true,
    athlete: { firstName: "Yousef", group: "Performance Group" },
    season: "Autumn ladder",
    rating: tennis.overall,
    tier: tennis.tier,
    stats: tennis.stats,
    rank: 3,
    of: 24,
    plays: "Right-handed",
    recent: ["W", "W", "L", "W", "W"],
  },
  {
    slug: "basketball",
    name: SPORTS.basketball.name,
    ...visual(CARD_CONFIGS.basketball, "statLine"),
    inRegistry: true,
    athlete: { firstName: "Hana", group: "U14 Roster" },
    season: "League season",
    overall: basketball.overall,
    tier: basketball.tier,
    skills: basketball.stats,
    position: "PG",
    line: (CARD_CONFIGS.basketball.line ?? []).map((s) => ({
      abbr: s.abbr,
      label: s.label ?? s.abbr,
      value: BASKETBALL_LINE[s.key] ?? "—",
    })),
  },
  {
    slug: "karate",
    name: SPORTS.karate.name,
    ...visual(CARD_CONFIGS.karate, "belt"),
    inRegistry: true,
    athlete: { firstName: "Adam", group: "Tuesday Class" },
    season: "Grading cycle 3",
    belt: "Green",
    beltColor: "oklch(0.58 0.14 150)", // Green — see BELT_COLOR
    stripes: 2,
    maxStripes: CARD_CONFIGS.karate.grade?.maxStripes ?? 3,
    techniques: karate.stats,
    nextGrading: "14 Dec",
    passed: 11,
    total: 14,
  },
  {
    slug: "gymnastics",
    name: SPORTS.gymnastics.name,
    ...visual(CARD_CONFIGS.gymnastics, "level"),
    inRegistry: true,
    athlete: { firstName: "Sara", group: "Level squad" },
    season: "This term",
    level: 4,
    of: 10,
    apparatus: apparatus({ floor: 7, vault: 5, bars: 4, beam: 6 }),
  },
  {
    slug: "athletics",
    name: SPORTS.athletics.name,
    ...visual(CARD_CONFIGS.athletics, "pbBoard"),
    inRegistry: true,
    athlete: { firstName: "Khalid", group: "Sprint group" },
    season: "Outdoor season",
    best: "100m",
    events: pbEvents({
      m100: { pb: "12.84", seasonBest: "12.84", improved: true },
      m200: { pb: "26.40", seasonBest: "26.71", improved: false },
      longJump: { pb: "5.12 m", seasonBest: "5.12 m", improved: true },
      m400: { pb: "61.90", seasonBest: "61.90", improved: true },
    }),
  },
  {
    slug: "generic",
    name: "Your sport",
    ...visual(CARD_CONFIGS.generic, "rating"),
    inRegistry: true,
    athlete: { firstName: "Maya", group: "Saturday Group" },
    season: "This term",
    position: siteTerminology("generic", DEFAULT_LOCALE).position,
    delta: 2,
    ...generic,
  },
];

/**
 * The demo card for a sport. The universal card's position word follows the page language
 * (`sport-terms.ts`: Arabic and Russian words for `ar` and `ru`, English for every other locale).
 */
export function sportCard(slug: string, locale: Locale = DEFAULT_LOCALE): SportCard {
  const card = SPORT_CARDS.find((c) => c.slug === slug) ?? SPORT_CARDS[SPORT_CARDS.length - 1]!;
  return card.slug === "generic" && card.layout === "rating"
    ? { ...card, position: siteTerminology("generic", locale).position }
    : card;
}

/** Pictogram and surface pattern for a registry sport key (falls back to the generic card). */
export function sportVisual(slug: string): { pictogram: PictogramName; pattern: PatternKey } {
  const c = sportCard(slug);
  return { pictogram: c.pictogram, pattern: c.pattern };
}

/**
 * Belt colours are sport content (a green belt is green), not brand colours; they appear
 * only as the belt band itself. Order comes from the registry's karate `belt` options.
 */
const BELT_COLOR: Record<string, string> = {
  White: "oklch(0.97 0.002 125)",
  Yellow: "oklch(0.88 0.16 95)",
  Orange: "oklch(0.74 0.16 55)",
  Green: "oklch(0.58 0.14 150)",
  Blue: "oklch(0.55 0.15 250)",
  Purple: "oklch(0.5 0.16 305)",
  Brown: "oklch(0.45 0.08 55)",
  Black: "oklch(0.2 0.01 125)",
};

export const BELT_ORDER: readonly { name: string; color: string }[] = (
  SPORTS.karate.attributeSet.attributes.find((a) => a.key === "belt")?.options ?? []
).map((name) => ({ name, color: BELT_COLOR[name] ?? "oklch(0.7 0 0)" }));
