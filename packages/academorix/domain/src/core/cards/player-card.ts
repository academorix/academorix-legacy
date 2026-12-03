/**
 * The player card: one view model for every sport, built from `SportConfig.card` and the
 * athlete's assessed attribute values. Screens switch on `card.layout` only — never on a
 * sport's name. Also: tiers (and their "Elite" display label), the "evolved" moment when an
 * assessment raises the tier, card history per season, special cards, the junior
 * "hide numbers" rule, the photo/portrait rule and the share-safety rule for minors.
 *
 * Juniors: a junior's overall is relative to their age group (see `CARD_TIER_THRESHOLDS`) —
 * the card says which group (`ratedAgainst`, "vs U10") so a family never reads an U10's
 * 78 as an adult's 78.
 */
import { ADULT_AGE } from "../people/athletes";
import { cardNumbersHidden, type CardSettings } from "./card-settings";
import type { SpecialCardBadge } from "./card-specials";
import { beltProgress, type BeltProgress } from "../sports/belts";
import {
  LEVEL_CARD_LEVELS,
  TIER_LABEL,
  TIERS,
  type CardLayout,
  type CardStatDef,
  type CardTierScale,
  type SportCardConfig,
  type SportPictogram,
  type SurfacePattern,
} from "./card-config";
import {
  sport,
  SPORTS,
  type AttributeDef,
  type AttributeValues,
  type Tier,
} from "../sports/sports";
import { formatSwimDelta, formatSwimTime, swimImprovement, type SwimStroke } from "../sports/swim";

// --- tiers -------------------------------------------------------------------------------

/** 0 (bronze) … 3 (diamond / "Elite"). */
export function tierRank(tier: Tier): number {
  return TIERS.indexOf(tier);
}

/** The tier for `value` on `scale`, or null when the scale has no tiers or no value. */
export function tierFor(scale: CardTierScale, value: number | null): Tier | null {
  if (scale.basis === "none" || value === null) return null;
  for (const band of scale.bands) if (value >= band.min) return band.tier;
  return null;
}

/** "Elite" for `diamond`; the others by name. */
export function tierLabel(tier: Tier): string {
  return TIER_LABEL[tier];
}

// --- the view model ----------------------------------------------------------------------

export interface CardStat {
  key: string;
  abbr: string;
  label: string;
  value: number | null;
  /** Formatted for the card face ("84", "31.42", "—"). */
  display: string;
  /** Change since the previous assessment, in the stat's own direction (positive = better). */
  delta: number | null;
  /** For level cards: skills needed. */
  total?: number;
}

export interface SwimEventStat extends CardStat {
  stroke: SwimStroke;
  distance: number;
  /** A new personal best against the previous record. */
  isNewPb: boolean;
  /** "-1.18" (faster) against the previous record. */
  deltaDisplay: string | null;
}

interface CardBase {
  sportKey: string;
  sportName: string;
  layout: CardLayout;
  pattern: SurfacePattern;
  pictogram: SportPictogram;
  /** First name only when built for sharing a minor's card (see `shareableCard`). */
  athleteName: string;
  /** Team / group name; dropped from a minor's shared card. */
  group: string | null;
  season: string | null;
  tier: Tier | null;
  tierLabel: string | null;
  /** Select attributes as chips: position, preferred foot, stroke… */
  meta: readonly { key: string; label: string; value: string }[];
  /** Short accessible summary of the whole card. */
  summary: string;
  /**
   * The age group the overall is relative to ("U10"), for tiered cards of a team with an
   * age group. null for open / adult groups and untiered layouts.
   */
  ratedAgainst: string | null;
  /**
   * True when the academy hides numbers for this athlete's age (`hideCardNumbers`): every
   * number on the view model has been removed, not just hidden by the renderer.
   */
  numbersHidden: boolean;
  /** A coach-awarded special card this card is dressed as, if any (`withSpecial`). */
  special: SpecialCardBadge | null;
}

export interface RatingCardView extends CardBase {
  layout: "rating";
  overall: number | null;
  position: string | null;
  stats: readonly CardStat[];
  /** Change in overall since the previous assessment. */
  overallDelta: number | null;
}

export interface LaneCardView extends CardBase {
  layout: "lane";
  events: readonly SwimEventStat[];
  /** The best event by improvement (else the first recorded). */
  headline: SwimEventStat | null;
  stroke: string | null;
}

export interface LadderCardView extends CardBase {
  layout: "ladder";
  overall: number | null;
  stats: readonly CardStat[];
  plays: string | null;
  ladder: { rank: number; of: number } | null;
  recent: readonly ("W" | "L")[];
}

export interface StatLineCardView extends CardBase {
  layout: "statLine";
  overall: number | null;
  position: string | null;
  skills: readonly CardStat[];
  line: readonly { key: string; abbr: string; label: string; display: string }[];
}

export interface BeltCardView extends CardBase {
  layout: "belt";
  progress: BeltProgress;
  techniques: readonly CardStat[];
  nextGrading: string | null;
}

export interface LevelCardView extends CardBase {
  layout: "level";
  level: number | null;
  of: number;
  apparatus: readonly CardStat[];
}

export interface PbBoardCardView extends CardBase {
  layout: "pbBoard";
  events: readonly (CardStat & { improved: boolean })[];
  best: CardStat | null;
}

export type PlayerCardView =
  | RatingCardView
  | LaneCardView
  | LadderCardView
  | StatLineCardView
  | BeltCardView
  | LevelCardView
  | PbBoardCardView;

/** Data that arrives from outside assessments (match stats, ladders, the grading calendar). */
export interface CardExternals {
  ladder?: { rank: number; of: number } | null;
  recent?: readonly ("W" | "L")[];
  /** Keyed by the config's `line` keys (pts, reb, ast, fgPct). */
  statLine?: Readonly<Record<string, number | string>>;
  /** Formatted date of the next grading. */
  nextGrading?: string | null;
}

export interface PlayerCardInput {
  /** A registry sport key; anything else renders the generic card. */
  sportKey: string;
  values: AttributeValues;
  /** The previous assessment / season, for deltas, PBs and improvement. */
  previous?: AttributeValues | null;
  athlete: { firstName: string; lastName?: string | null };
  group?: string | null;
  season?: string | null;
  /** The team's age group ("U10", "Open"); a junior's overall is relative to it. */
  ageGroup?: string | null;
  externals?: CardExternals;
}

const DASH = "—";

/** The card config for a registry sport (unknown keys → generic). */
export function cardConfig(key: string): SportCardConfig {
  return sport(key).card;
}

function sportNameOf(key: string): string {
  return sport(key).name;
}

function attributeDefs(key: string): readonly AttributeDef[] {
  return key in SPORTS ? sport(key).attributeSet.attributes : [];
}

function num(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

function str(v: unknown): string | null {
  return typeof v === "string" && v.trim() ? v : null;
}

function statOf(
  def: CardStatDef,
  defs: readonly AttributeDef[],
  values: AttributeValues,
  previous: AttributeValues | null | undefined,
): CardStat {
  const attr = defs.find((d) => d.key === def.key);
  const label = def.label ?? attr?.label ?? def.abbr;
  const lower = def.lowerIsBetter ?? attr?.lowerIsBetter ?? false;
  const value = num(values[def.key]);
  const prev = previous ? num(previous[def.key]) : null;
  const delta =
    value === null || prev === null
      ? null
      : Math.round((lower ? prev - value : value - prev) * 100) / 100;
  const isTime = attr?.type === "duration" || def.unit === "s";
  const display =
    value === null
      ? DASH
      : isTime
        ? formatSwimTime(value)
        : def.total !== undefined
          ? `${value}/${def.total}`
          : def.unit && def.unit !== "s"
            ? `${value}${def.unit === "%" ? "%" : ` ${def.unit}`}`
            : String(value);
  return {
    key: def.key,
    abbr: def.abbr,
    label,
    value,
    display,
    delta,
    ...(def.total !== undefined ? { total: def.total } : {}),
  };
}

/** Rating attributes averaged (1–99), rounded; null when none are rated. */
function averageOf(stats: readonly CardStat[]): number | null {
  const nums = stats.map((s) => s.value).filter((v): v is number => v !== null);
  if (nums.length === 0) return null;
  return Math.round(nums.reduce((a, b) => a + b, 0) / nums.length);
}

function metaOf(
  cfg: SportCardConfig,
  defs: readonly AttributeDef[],
  values: AttributeValues,
): CardBase["meta"] {
  const keys = [
    ...(cfg.position ? [cfg.position] : []),
    ...cfg.meta.filter((k) => k !== cfg.position),
  ];
  return keys.flatMap((k) => {
    const v = values[k];
    if (v === undefined || v === "" || v === null) return [];
    const label = defs.find((d) => d.key === k)?.label ?? k;
    return [{ key: k, label, value: typeof v === "boolean" ? (v ? "Yes" : "No") : String(v) }];
  });
}

/** "U10" → "U10"; "Open", "Senior", "" → null (not a junior age group). */
function juniorGroup(ageGroup: string | null | undefined): string | null {
  const g = ageGroup?.trim() ?? "";
  return /^U\d{1,2}$/i.test(g) ? g.toUpperCase() : null;
}

function nameOf(athlete: PlayerCardInput["athlete"]): string {
  return [athlete.firstName, athlete.lastName].filter(Boolean).join(" ");
}

/** Builds the card for any sport from `SportConfig.card` — the only place layouts are decided. */
export function buildPlayerCard(input: PlayerCardInput): PlayerCardView {
  const key = input.sportKey in SPORTS ? input.sportKey : "generic";
  const cfg = cardConfig(key);
  const defs = attributeDefs(key);
  const { values, previous } = input;
  const stats = cfg.stats.map((d) => statOf(d, defs, values, previous));
  const ext = input.externals ?? {};
  const athleteName = nameOf(input.athlete);
  const base = {
    sportKey: key,
    sportName: sportNameOf(key),
    pattern: cfg.pattern,
    pictogram: cfg.pictogram,
    athleteName,
    group: input.group ?? null,
    season: input.season ?? null,
    meta: metaOf(cfg, defs, values),
    ratedAgainst: cfg.tiers.basis === "overall" ? juniorGroup(input.ageGroup) : null,
    numbersHidden: false,
    special: null,
  };
  const withTier = (value: number | null) => {
    const tier = tierFor(cfg.tiers, value);
    return { tier, tierLabel: tier ? TIER_LABEL[tier] : null };
  };
  const position = cfg.position ? str(values[cfg.position]) : null;

  switch (cfg.layout) {
    case "rating": {
      const overall = averageOf(stats);
      const prevOverall = previous
        ? averageOf(cfg.stats.map((d) => statOf(d, defs, previous, null)))
        : null;
      const t = withTier(overall);
      return {
        ...base,
        layout: "rating",
        ...t,
        overall,
        position,
        stats,
        overallDelta: overall !== null && prevOverall !== null ? overall - prevOverall : null,
        summary:
          overall === null
            ? `${athleteName}, ${base.sportName} card, not yet rated`
            : `${athleteName}, ${base.sportName} card, overall ${overall}, ${t.tierLabel} tier${position ? `, ${position}` : ""}`,
      };
    }
    case "lane": {
      const events: SwimEventStat[] = cfg.stats.map((d, i) => {
        const s = stats[i]!;
        const prev = previous ? num(previous[d.key]) : null;
        const imp = swimImprovement(prev, s.value);
        return {
          ...s,
          stroke: d.event?.stroke ?? "Freestyle",
          distance: d.event?.distance ?? 50,
          isNewPb: s.value !== null && prev !== null && s.value < prev,
          deltaDisplay: imp ? formatSwimDelta(-imp.seconds) : null,
        };
      });
      const recorded = events.filter((e) => e.value !== null);
      const headline =
        [...recorded].sort((a, b) => (b.delta ?? -Infinity) - (a.delta ?? -Infinity))[0] ?? null;
      return {
        ...base,
        layout: "lane",
        tier: null,
        tierLabel: null,
        events,
        headline,
        stroke: position,
        summary: `${athleteName}, ${base.sportName} card, ${recorded.length} of ${events.length} personal bests recorded${headline ? `, best ${headline.label} ${headline.display}` : ""}`,
      };
    }
    case "ladder": {
      const overall = averageOf(stats);
      const t = withTier(overall);
      const ladder = ext.ladder ?? null;
      return {
        ...base,
        layout: "ladder",
        ...t,
        overall,
        stats,
        plays: position,
        ladder,
        recent: ext.recent ?? [],
        summary: `${athleteName}, ${base.sportName} card, rating ${overall ?? "not set"}${t.tierLabel ? `, ${t.tierLabel} tier` : ""}${ladder ? `, ladder rank ${ladder.rank} of ${ladder.of}` : ""}`,
      };
    }
    case "statLine": {
      const overall = averageOf(stats);
      const t = withTier(overall);
      const line = (cfg.line ?? []).map((d) => {
        const v = ext.statLine?.[d.key];
        return {
          key: d.key,
          abbr: d.abbr,
          label: d.label ?? d.abbr,
          display:
            v === undefined || v === null || v === "" ? DASH : `${v}${d.unit === "%" ? "%" : ""}`,
        };
      });
      return {
        ...base,
        layout: "statLine",
        ...t,
        overall,
        position,
        skills: stats,
        line,
        summary: `${athleteName}, ${base.sportName} card, overall ${overall ?? "not set"}${t.tierLabel ? `, ${t.tierLabel} tier` : ""}${position ? `, ${position}` : ""}`,
      };
    }
    case "belt": {
      const g = cfg.grade!;
      const order = defs.find((d) => d.key === g.attribute)?.options ?? [];
      const progress = beltProgress(
        order,
        values[g.attribute],
        values[g.stripesAttribute],
        g.maxStripes,
      );
      const t = withTier(progress.index < 0 ? null : progress.fraction);
      return {
        ...base,
        layout: "belt",
        ...t,
        progress,
        techniques: stats,
        nextGrading: ext.nextGrading ?? null,
        summary: progress.belt
          ? `${athleteName}, ${base.sportName} card, ${progress.belt} belt, ${progress.stripes} of ${progress.maxStripes} stripes${progress.readyToGrade ? ", ready to grade" : ""}`
          : `${athleteName}, ${base.sportName} card, no belt recorded`,
      };
    }
    case "level": {
      const level = num(values[cfg.grade?.attribute ?? "level"]);
      return {
        ...base,
        layout: "level",
        tier: null,
        tierLabel: null,
        level,
        of: LEVEL_CARD_LEVELS,
        apparatus: stats,
        summary: `${athleteName}, ${base.sportName} card, level ${level ?? "not set"} of ${LEVEL_CARD_LEVELS}`,
      };
    }
    case "pbBoard": {
      const events = stats.map((s) => ({ ...s, improved: (s.delta ?? 0) > 0 }));
      const best = events.find((e) => e.improved) ?? events.find((e) => e.value !== null) ?? null;
      return {
        ...base,
        layout: "pbBoard",
        tier: null,
        tierLabel: null,
        events,
        best,
        summary: `${athleteName}, ${base.sportName} card, ${events.filter((e) => e.value !== null).length} personal bests${best ? `, best ${best.label} ${best.display}` : ""}`,
      };
    }
  }
}

// --- junior numbers, special cards -------------------------------------------------------

function tierOnlySummary(card: PlayerCardView): string {
  return `${card.athleteName}, ${card.sportName} card${card.tierLabel ? `, ${card.tierLabel} tier` : ""}${card.special ? `, ${card.special.label}` : ""}`;
}

/**
 * The card with every number removed — overall, stats, times, ladder rank, level, stat line —
 * leaving the tier colour, belt, position/meta chips and badges. Used under the academy's
 * `hideNumbersUnderAge`. The numbers are dropped from the view model itself, so no renderer
 * (or shared image) can show them by mistake.
 */
export function hideCardNumbers<C extends PlayerCardView>(card: C): C {
  const base = { ...card, numbersHidden: true };
  let out: PlayerCardView;
  switch (card.layout) {
    case "rating":
      out = { ...(base as RatingCardView), overall: null, stats: [], overallDelta: null };
      break;
    case "lane":
      out = { ...(base as LaneCardView), events: [], headline: null };
      break;
    case "ladder":
      out = { ...(base as LadderCardView), overall: null, stats: [], ladder: null, recent: [] };
      break;
    case "statLine":
      out = { ...(base as StatLineCardView), overall: null, skills: [], line: [] };
      break;
    case "belt":
      out = { ...(base as BeltCardView), techniques: [] };
      break;
    case "level":
      out = { ...(base as LevelCardView), level: null, apparatus: [] };
      break;
    case "pbBoard":
      out = { ...(base as PbBoardCardView), events: [], best: null };
      break;
  }
  return { ...out, summary: tierOnlySummary(out) } as C;
}

/** The academy setting applied for this athlete's age. */
export function applyCardSettings<C extends PlayerCardView>(
  card: C,
  settings: CardSettings,
  age: number,
): C {
  return cardNumbersHidden(settings, age) ? hideCardNumbers(card) : card;
}

/** The card dressed as a special card (Player of the Match, …). The tier is unchanged. */
export function withSpecial<C extends PlayerCardView>(card: C, special: SpecialCardBadge): C {
  const tag = `${special.label}${special.title ? `, ${special.title}` : ""}`;
  return { ...card, special, summary: `${card.summary}, ${tag}` };
}

// --- portrait ----------------------------------------------------------------------------

/**
 * What sits in the card's portrait slot:
 * - `avatar`: the stylised full-body render made from the photo (`avatars.ts`, row 12.25);
 * - `cutout`: the subject lifted from the photo on device (transparent PNG), over the tier;
 * - `photo`: the original photo, which the renderer fades into the tier with a gradient mask
 *   (no on-device segmentation available — Android today);
 * - `silhouette`: no photo, or no photo consent. Consent is checked here so a stored photo
 *   can never reach the card face once consent is withdrawn.
 */
export type CardPortrait =
  | { kind: "avatar"; uri: string }
  | { kind: "cutout"; uri: string }
  | { kind: "photo"; uri: string }
  | { kind: "silhouette"; reason: "no_photo" | "no_consent" };

export function cardPortrait(input: {
  photoConsent: boolean;
  photoUri: string | null;
  cutoutUri: string | null;
  avatarUri?: string | null;
}): CardPortrait {
  if (!input.photoConsent) return { kind: "silhouette", reason: "no_consent" };
  if (input.avatarUri) return { kind: "avatar", uri: input.avatarUri };
  if (input.cutoutUri) return { kind: "cutout", uri: input.cutoutUri };
  if (input.photoUri) return { kind: "photo", uri: input.photoUri };
  return { kind: "silhouette", reason: "no_photo" };
}

/**
 * The portrait a SHARED card may carry (ACA-3607): the drawn character only, never a photo. The
 * stylised avatar stays (a drawn render, never a photo likeness: `checkAvatarResult`); a cut-out or
 * a photo (both are the child's real picture) becomes the drawn silhouette. The card on screen keeps
 * its portrait; only what leaves the phone is narrowed.
 *
 * @param portrait - the consent-checked portrait the card shows on screen.
 * @returns the portrait the share picture draws.
 */
export function sharePortrait(portrait: CardPortrait): CardPortrait {
  if (portrait.kind === "avatar" || portrait.kind === "silhouette") return portrait;
  return { kind: "silhouette", reason: "no_photo" };
}

// --- evolution ---------------------------------------------------------------------------

export interface CardEvolution {
  from: Tier;
  to: Tier;
  fromLabel: string;
  toLabel: string;
}

/**
 * The "evolved" moment: the new assessment's card sits in a higher tier than the previous
 * one. Null when there was no previous tier, the tier held or fell, or the layout is untiered.
 */
export function detectEvolution(
  before: Pick<PlayerCardView, "tier"> | null | undefined,
  after: Pick<PlayerCardView, "tier">,
): CardEvolution | null {
  if (!before?.tier || !after.tier) return null;
  if (tierRank(after.tier) <= tierRank(before.tier)) return null;
  return {
    from: before.tier,
    to: after.tier,
    fromLabel: TIER_LABEL[before.tier],
    toLabel: TIER_LABEL[after.tier],
  };
}

// --- history -----------------------------------------------------------------------------

export interface CardHistorySource {
  /** Stable id (season id). */
  seasonId: string;
  seasonName: string;
  /** ISO date; orders the history. */
  startsOn: string;
  values: AttributeValues;
  group?: string | null;
}

export interface CardHistoryEntry {
  seasonId: string;
  seasonName: string;
  card: PlayerCardView;
  evolved: CardEvolution | null;
}

/**
 * One card per season for one sport, oldest first; each built against the season before it
 * (for deltas and PBs) and flagged when it evolved.
 */
export function cardHistory(
  sportKey: string,
  athlete: PlayerCardInput["athlete"],
  seasons: readonly CardHistorySource[],
): CardHistoryEntry[] {
  const ordered = [...seasons].sort((a, b) => a.startsOn.localeCompare(b.startsOn));
  const out: CardHistoryEntry[] = [];
  let prev: CardHistorySource | null = null;
  let prevCard: PlayerCardView | null = null;
  for (const s of ordered) {
    const card = buildPlayerCard({
      sportKey,
      values: s.values,
      previous: prev?.values ?? null,
      athlete,
      group: s.group ?? null,
      season: s.seasonName,
    });
    out.push({
      seasonId: s.seasonId,
      seasonName: s.seasonName,
      card,
      evolved: detectEvolution(prevCard, card),
    });
    prev = s;
    prevCard = card;
  }
  return out;
}

// --- share safety ------------------------------------------------------------------------

export interface ShareCheckInput {
  age: number;
  /**
   * The effective `photo` consent. For a minor it gates any sharing; for an adult it gates
   * only the picture (`image`).
   */
  guardianConsent: boolean;
}

export type ShareDecision =
  | {
      allowed: true;
      minor: boolean;
      /**
       * The card may leave as a picture (view-shot) — only with photo consent, adults too:
       * the picture can carry the athlete's photo. Without it an adult shares the caption only.
       */
      image: boolean;
    }
  | { allowed: false; minor: true; reason: string };

/**
 * The share-safety rule. A minor's card can be shared only with guardian consent; the shared
 * card then shows the first name only and no group, school or location (`shareableCard`).
 */
export function cardShareDecision(input: ShareCheckInput): ShareDecision {
  const minor = input.age < ADULT_AGE;
  if (!minor) return { allowed: true, minor: false, image: input.guardianConsent };
  if (!input.guardianConsent)
    return {
      allowed: false,
      minor: true,
      reason: "A guardian needs to give photo consent before this card can be shared.",
    };
  return { allowed: true, minor: true, image: true };
}

/**
 * The card as it may leave the app. For a minor: first name only, no group (team names can carry
 * a school or place) and no `ratedAgainst` (its age group, "vs U10", says how old the child is;
 * ACA-3607). The view model never holds a school or location at all. `firstNameOnly` applies the
 * same stripping to an adult's card (the phone's shared picture always carries the first name
 * alone): one rule for every share path, the console's and the phone's. Throws when sharing isn't
 * allowed, so a caller can't skip the check.
 */
export function shareableCard<C extends PlayerCardView>(
  card: C,
  athlete: { firstName: string },
  decision: ShareDecision,
  options: { firstNameOnly?: boolean } = {},
): C {
  if (!decision.allowed) throw new Error(decision.reason);
  if (!decision.minor && !options.firstNameOnly) return card;
  const firstName = athlete.firstName.trim().split(/\s+/)[0] ?? athlete.firstName;
  const summary = card.summary.split(card.athleteName).join(firstName);
  return { ...card, athleteName: firstName, group: null, ratedAgainst: null, summary };
}
