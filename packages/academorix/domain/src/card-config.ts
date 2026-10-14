/**
 * `SportConfig.card` — how a sport's player card is laid out, which stats it shows and how
 * its tier is decided. One `PlayerCard` renders every sport from this data; there is no
 * per-sport screen code. Ported from the landing's `apps/web/lib/marketing/sport-cards.ts`
 * (which keeps only its illustrative demo values).
 *
 * This file imports types only from `./sports` (which imports these constants), so there
 * is no runtime import cycle.
 */
import type { SwimStroke } from "./swim";
import type { SportKey, Tier } from "./sports";

/** The card shapes. `level` and `pbBoard` serve roadmap sports (gymnastics, athletics). */
export type CardLayout = "rating" | "lane" | "ladder" | "statLine" | "belt" | "level" | "pbBoard";

/** Sport surface pattern (drawn by `@academorix/brand/sport-patterns`, 24-grid grammar). */
export type SurfacePattern =
  | "pitch"
  | "lanes"
  | "tennisCourt"
  | "basketballCourt"
  | "mat"
  | "track"
  | "floor"
  | "grid";

/** A `sport-*` pictogram name in `@academorix/brand/pictograms`. */
export type SportPictogram = `sport-${string}`;

/** One stat on the card. */
export interface CardStatDef {
  /** Attribute key (source `attribute`) or an external stat key (source `external`). */
  key: string;
  /** Short label on the card face: PAC, SHO, 50 FR… */
  abbr: string;
  /**
   * `attribute` = a coach's assessment value from the sport's attribute set (the label comes
   * from there); `external` = a stat that arrives from outside assessments (match stats, a
   * ladder) and carries its own `label`.
   */
  source: "attribute" | "external";
  label?: string;
  /** Swim events: the stroke × distance grid. */
  event?: { stroke: SwimStroke; distance: number };
  /** Roadmap level cards: skills needed on this apparatus. */
  total?: number;
  /** Display unit for external / roadmap numeric stats ("s", "m"). */
  unit?: string;
  /** Lower is better (times). Attribute stats read `lowerIsBetter` from the attribute set. */
  lowerIsBetter?: boolean;
}

/** One tier band: the tier applies from `min` (inclusive) of the scale's basis. */
export interface TierBand {
  tier: Tier;
  min: number;
}

/**
 * How the tier is decided.
 * - `overall`: the average of the rating attributes (1–99) against `bands`.
 * - `grade`: progression 0–1 through the grade order (belt index + stripes) against `bands`.
 * - `none`: the card has no tier (times and PB boards evolve through personal bests).
 */
export interface CardTierScale {
  basis: "overall" | "grade" | "none";
  /** Highest first. */
  bands: readonly TierBand[];
}

/** Graded sports: which attributes hold the belt and its stripes. */
export interface CardGradeConfig {
  attribute: string;
  stripesAttribute: string;
  maxStripes: number;
}

export interface SportCardConfig {
  layout: CardLayout;
  stats: readonly CardStatDef[];
  tiers: CardTierScale;
  /** Select attributes shown as chips beside the headline (position, foot, stroke…). */
  meta: readonly string[];
  /** The select attribute that is the card's position/role line, if any. */
  position?: string;
  grade?: CardGradeConfig;
  /** External stat line (basketball PTS · REB · AST · FG%). */
  line?: readonly CardStatDef[];
  pattern: SurfacePattern;
  pictogram: SportPictogram;
}

/** Tier display order, lowest first. */
export const TIERS: readonly Tier[] = ["bronze", "silver", "gold", "diamond"];

/**
 * Display name of a tier. The domain's top tier `diamond` is shown as "Elite" everywhere
 * (landing, console, apps) — the key stays `diamond` so stored data never changes.
 */
export const TIER_LABEL: Readonly<Record<Tier, string>> = {
  bronze: "Bronze",
  silver: "Silver",
  gold: "Gold",
  diamond: "Elite",
};

/**
 * The overall-rating thresholds, one place for every surface (card, landing, console):
 *
 * | Tier   | Overall |
 * | ------ | ------- |
 * | Bronze | < 65    |
 * | Silver | 65–74   |
 * | Gold   | 75–84   |
 * | Elite  | 85+     |
 *
 * For juniors the overall is **relative to the age group**: coaches rate an U10 against
 * what is expected of an U10, not against an adult. A Gold U10 and a Gold U18 are equally
 * strong for their age — the thresholds are the same, the reference group differs (the
 * card names it, see `PlayerCardView.ratedAgainst`). Nothing converts one age group's
 * overall into another's.
 */
export const CARD_TIER_THRESHOLDS = { silver: 65, gold: 75, elite: 85 } as const;

/** The rating bands `ratingTier` uses, highest first (from `CARD_TIER_THRESHOLDS`). */
export const RATING_TIER_BANDS: readonly TierBand[] = [
  { tier: "diamond", min: CARD_TIER_THRESHOLDS.elite },
  { tier: "gold", min: CARD_TIER_THRESHOLDS.gold },
  { tier: "silver", min: CARD_TIER_THRESHOLDS.silver },
  { tier: "bronze", min: 0 },
];

/** Only the Elite tier carries the animated sheen (renderers honour reduced motion). */
export function tierHasSheen(tier: Tier | null): boolean {
  return tier === "diamond";
}

/** Grade bands over 0–1 progression: the top belt is Elite, the upper third gold. */
export const GRADE_TIER_BANDS: readonly TierBand[] = [
  { tier: "diamond", min: 1 },
  { tier: "gold", min: 0.66 },
  { tier: "silver", min: 0.33 },
  { tier: "bronze", min: 0 },
];

const byOverall: CardTierScale = { basis: "overall", bands: RATING_TIER_BANDS };
const noTier: CardTierScale = { basis: "none", bands: [] };

const attr = (key: string, abbr: string): CardStatDef => ({ key, abbr, source: "attribute" });

/** `SportConfig.card` for every registry sport. */
export const CARD_CONFIGS: Readonly<Record<SportKey, SportCardConfig>> = {
  football: {
    layout: "rating",
    stats: [
      attr("pac", "PAC"),
      attr("sho", "SHO"),
      attr("pas", "PAS"),
      attr("dri", "DRI"),
      attr("def", "DEF"),
      attr("phy", "PHY"),
    ],
    tiers: byOverall,
    meta: ["foot"],
    position: "position",
    pattern: "pitch",
    pictogram: "sport-football",
  },
  swimming: {
    layout: "lane",
    stats: [
      { ...attr("free50", "50 FR"), event: { stroke: "Freestyle", distance: 50 } },
      { ...attr("back50", "50 BK"), event: { stroke: "Backstroke", distance: 50 } },
      { ...attr("breast50", "50 BR"), event: { stroke: "Breaststroke", distance: 50 } },
      { ...attr("fly50", "50 FL"), event: { stroke: "Butterfly", distance: 50 } },
    ],
    tiers: noTier,
    meta: ["stroke"],
    position: "stroke",
    pattern: "lanes",
    pictogram: "sport-swimming",
  },
  tennis: {
    layout: "ladder",
    stats: [
      attr("serve", "SRV"),
      attr("forehand", "FH"),
      attr("backhand", "BH"),
      attr("volley", "VOL"),
      attr("movement", "MOV"),
    ],
    tiers: byOverall,
    meta: ["hand"],
    position: "hand",
    pattern: "tennisCourt",
    pictogram: "sport-tennis",
  },
  basketball: {
    layout: "statLine",
    stats: [
      attr("shooting", "SHT"),
      attr("handling", "HND"),
      attr("passing", "PAS"),
      attr("defense", "DEF"),
      attr("rebounding", "REB"),
    ],
    line: [
      { key: "pts", abbr: "PTS", label: "Points per game", source: "external" },
      { key: "reb", abbr: "REB", label: "Rebounds per game", source: "external" },
      { key: "ast", abbr: "AST", label: "Assists per game", source: "external" },
      { key: "fgPct", abbr: "FG%", label: "Field goal percentage", source: "external", unit: "%" },
    ],
    tiers: byOverall,
    meta: [],
    position: "position",
    pattern: "basketballCourt",
    pictogram: "sport-basketball",
  },
  karate: {
    layout: "belt",
    stats: [attr("kihon", "KIH"), attr("kata", "KAT"), attr("kumite", "KUM")],
    tiers: { basis: "grade", bands: GRADE_TIER_BANDS },
    meta: [],
    grade: { attribute: "belt", stripesAttribute: "stripes", maxStripes: 3 },
    pattern: "mat",
    pictogram: "sport-martial-arts",
  },
  generic: {
    layout: "rating",
    stats: [attr("skill", "SKL"), attr("effort", "EFF"), attr("teamwork", "TMW")],
    tiers: byOverall,
    meta: [],
    pattern: "grid",
    pictogram: "sport-other",
  },
};

/** Sports on the roadmap: previewable (landing, demos) but not enabled for tenants yet. */
export type RoadmapSportKey = "gymnastics" | "athletics";

export interface RoadmapSport {
  key: RoadmapSportKey;
  name: string;
  status: "roadmap";
  card: SportCardConfig;
}

/**
 * Gymnastics (level card) and athletics (PB board) are kept out of `SportKey` on purpose:
 * adding them there would make them enable-able and would need attribute sets, terminology
 * and capabilities. Their card shapes live here so the card, landing and demos can render them.
 */
export const ROADMAP_SPORTS: Readonly<Record<RoadmapSportKey, RoadmapSport>> = {
  gymnastics: {
    key: "gymnastics",
    name: "Gymnastics",
    status: "roadmap",
    card: {
      layout: "level",
      stats: [
        { key: "floor", abbr: "FX", label: "Floor", source: "attribute", total: 8 },
        { key: "vault", abbr: "VT", label: "Vault", source: "attribute", total: 6 },
        { key: "bars", abbr: "UB", label: "Bars", source: "attribute", total: 7 },
        { key: "beam", abbr: "BB", label: "Beam", source: "attribute", total: 8 },
      ],
      tiers: noTier,
      meta: [],
      grade: { attribute: "level", stripesAttribute: "", maxStripes: 0 },
      pattern: "floor",
      pictogram: "sport-gymnastics",
    },
  },
  athletics: {
    key: "athletics",
    name: "Athletics",
    status: "roadmap",
    card: {
      layout: "pbBoard",
      stats: [
        {
          key: "m100",
          abbr: "100m",
          label: "100m",
          source: "attribute",
          unit: "s",
          lowerIsBetter: true,
        },
        {
          key: "m200",
          abbr: "200m",
          label: "200m",
          source: "attribute",
          unit: "s",
          lowerIsBetter: true,
        },
        {
          key: "m400",
          abbr: "400m",
          label: "400m",
          source: "attribute",
          unit: "s",
          lowerIsBetter: true,
        },
        { key: "longJump", abbr: "LJ", label: "Long jump", source: "attribute", unit: "m" },
      ],
      tiers: noTier,
      meta: [],
      pattern: "track",
      pictogram: "sport-athletics",
    },
  },
};

/** Levels on a roadmap level card (gymnastics levels 1–10). */
export const LEVEL_CARD_LEVELS = 10;
