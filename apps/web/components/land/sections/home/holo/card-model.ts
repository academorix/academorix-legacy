/**
 * The holo player card's view: what one child's card shows on its face and its back, worked out
 * from the sport registry (`@academorix/domain`: the card config, the attribute set, the overall,
 * the tier and the swim-time format) and the content's values and words. Pure, so the server
 * builds it and the client island only draws it.
 */
import {
  CARD_CONFIGS,
  CARD_TIER_THRESHOLDS,
  LEVEL_CARD_LEVELS,
  overallRating,
  ratingTier,
  sport,
  type SportKey,
  type Tier,
} from "@academorix/domain";
import type { PictogramName } from "@academorix/brand/pictograms";

import type { HoloCardData, PatternKey, PlayerCardHoloSection } from "@/lib/marketing/content";
import { TIER_LABEL, formatSwimTime } from "@/lib/marketing/sport-cards";

export type HoloLabels = PlayerCardHoloSection["labels"];

/** The face's look: a tier's colours, or the sport family's for a card with no tier. */
export type HoloTone = "bronze" | "silver" | "gold" | "elite" | "aquatic" | "individual" | "team";

export interface HoloRow {
  label: string;
  /** 0 to 100: how full the bar is. */
  pct: number;
  value: string;
  improved: boolean;
  pb: boolean;
}

export interface HoloCardView {
  key: string;
  tone: HoloTone;
  /** Elite: the foil and one sweep of light (`tierHasSheen`). */
  foil: boolean;
  /** The plate in the corner: the tier ("Gold", with its bars), "Personal bests" or "Level 4". */
  plate: { text: string; bars: number; outline: boolean };
  sportName: string;
  pictogram: PictogramName;
  pattern: PatternKey;
  /** The big figure: the overall, a best time, a level. */
  big: string;
  /** A long figure (a time) is drawn smaller. */
  bigWide: boolean;
  /** Under the big figure: "vs U10", "50 m freestyle, best", "Level 4". */
  bigSub: string;
  chips: string[];
  name: string;
  photo?: string;
  avatar: string;
  stats: { value: string; abbr: string }[];
  twoColumns: boolean;
  foot: [string, string];
  back: {
    sportLine: string;
    whoLine: string;
    period: string;
    totals: { value: string; label: string }[];
    rowsTitle: string;
    rows: HoloRow[];
    measured?: string;
    quote: string;
    approvedBy: { line: string; photo?: string };
  };
  /** One spoken sentence of the card's values, for screen readers. */
  sr: string;
  /** Under the card in the picker: "Gold · Football", "Swimming · best times". */
  pickLine: string;
}

const fill = (template: string, values: Record<string, string | number>) =>
  template.replace(/\{(\w+)\}/g, (_, k: string) => String(values[k] ?? ""));

const TIER_TONE: Record<Tier, HoloTone> = {
  bronze: "bronze",
  silver: "silver",
  gold: "gold",
  diamond: "elite",
};

/** Bars on a tier's plate: one for bronze up to four for Elite. */
const TIER_BARS: Record<Tier, number> = { bronze: 1, silver: 2, gold: 3, diamond: 4 };

const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

/** The view of one card. */
export function holoCardView(card: HoloCardData, labels: HoloLabels): HoloCardView {
  const key = card.sport as SportKey;
  const config = CARD_CONFIGS[key] ?? CARD_CONFIGS.generic;
  const def = sport(key);
  const attributes = def.attributeSet.attributes;
  const values = Object.fromEntries(card.values.map((v) => [v.key, v.value]));
  const improved = new Set(card.improved ?? []);
  const label = (k: string, fallback?: string) =>
    attributes.find((a) => a.key === k)?.label ?? fallback ?? k;
  const common = {
    key: card.key,
    sportName: def.name,
    pictogram: config.pictogram as PictogramName,
    pattern: config.pattern as PatternKey,
    chips: card.chips ?? [],
    name: card.name,
    photo: card.photo,
    avatar: card.avatar,
    foot: [`${card.group} · ${card.season}`, card.academy] as [string, string],
  };
  const backCommon = {
    sportLine: `${def.name} · ${card.season}`,
    whoLine: card.role ? `${card.group} · ${card.role}` : card.group,
    period: card.period,
    totals: card.totals,
    measured: card.measured,
    quote: card.quote,
    approvedBy: card.approvedBy,
  };

  if (config.layout === "lane") {
    // Times: no tier; the card moves with personal bests.
    const stats = config.stats.map((s) => ({
      key: s.key,
      abbr: s.abbr,
      stroke: s.event?.stroke ?? label(s.key, s.label),
      time: values[s.key],
    }));
    const timed = stats.filter((s) => typeof s.time === "number");
    const slowest = Math.max(...timed.map((s) => s.time as number), 1);
    const first = stats[0];
    return {
      ...common,
      tone: "aquatic",
      foil: false,
      plate: { text: labels.personalBests, bars: 0, outline: true },
      big: formatSwimTime(first?.time),
      bigWide: true,
      bigSub: card.headline ?? "",
      stats: stats.map((s) => ({ value: formatSwimTime(s.time), abbr: s.abbr })),
      twoColumns: true,
      back: {
        ...backCommon,
        rowsTitle: labels.bestTimes,
        rows: stats.map((s) => ({
          label: s.stroke,
          // A faster time fills more of the bar (relative to the slowest of the card).
          pct: typeof s.time === "number" ? Math.round((slowest / s.time) * 70) : 0,
          value: formatSwimTime(s.time),
          improved: false,
          pb: improved.has(s.key),
        })),
      },
      sr: fill(labels.srTimes, {
        name: card.name,
        sport: lower(def.name),
        stats: stats.map((s) => `${lower(s.stroke)} ${formatSwimTime(s.time)}`).join(", "),
      }),
      pickLine: card.pickLine ?? def.name,
    };
  }

  if (config.layout === "level") {
    const level = card.level ?? 1;
    const rows = config.stats.map((s) => {
      const passed = values[s.key] ?? 0;
      const total = s.total ?? 0;
      return { key: s.key, abbr: s.abbr, label: s.label ?? label(s.key), passed, total };
    });
    const levelText = fill(labels.level, { level });
    return {
      ...common,
      tone: "individual",
      foil: false,
      plate: { text: levelText, bars: 0, outline: true },
      big: String(level),
      bigWide: false,
      bigSub: levelText,
      stats: rows.map((r) => ({ value: `${r.passed}/${r.total}`, abbr: r.abbr })),
      twoColumns: true,
      back: {
        ...backCommon,
        rowsTitle: fill(labels.skillsFor, { next: Math.min(level + 1, LEVEL_CARD_LEVELS) }),
        rows: rows.map((r) => ({
          label: r.label,
          pct: r.total ? Math.round((r.passed / r.total) * 100) : 0,
          value: fill(labels.of, { passed: r.passed, total: r.total }),
          improved: improved.has(r.key),
          pb: false,
        })),
      },
      sr: fill(labels.srLevel, {
        name: card.name,
        sport: lower(def.name),
        level,
        stats: rows
          .map((r) => `${lower(r.label)} ${fill(labels.of, { passed: r.passed, total: r.total })}`)
          .join(", "),
      }),
      pickLine: card.pickLine ?? `${def.name} · ${lower(levelText)}`,
    };
  }

  // Ratings: the overall is the average of the card's ratings, the tier from the thresholds.
  const overall = overallRating(key, values) ?? 0;
  const tier = ratingTier(overall);
  const rated = config.stats
    .filter((s) => s.source === "attribute")
    .map((s) => ({ key: s.key, abbr: s.abbr, label: label(s.key, s.label), value: values[s.key] }));
  const group = card.ageGroup ?? card.group;
  return {
    ...common,
    tone: TIER_TONE[tier],
    foil: tier === "diamond",
    plate: { text: TIER_LABEL[tier], bars: TIER_BARS[tier], outline: false },
    big: String(overall),
    bigWide: false,
    bigSub: fill(labels.against, { group }),
    stats: rated.map((s) => ({ value: String(s.value ?? "–"), abbr: s.abbr })),
    twoColumns: rated.length < 5,
    back: {
      ...backCommon,
      rowsTitle: fill(labels.ratingsAgainst, { group }),
      rows: rated.map((s) => ({
        label: s.label,
        pct: s.value ?? 0,
        value: String(s.value ?? "–"),
        improved: improved.has(s.key),
        pb: false,
      })),
    },
    sr: fill(labels.srRating, {
      name: card.name,
      sport: lower(def.name),
      tier: TIER_LABEL[tier],
      overall,
      group,
      stats: rated.map((s) => `${lower(s.label)} ${s.value ?? "–"}`).join(", "),
    }),
    pickLine: `${TIER_LABEL[tier]} · ${def.name}`,
  };
}

/** The tier ladder under the picker: the four tiers with their rule, from the thresholds. */
export function tierLadder(labels: HoloLabels) {
  const t = {
    silver: CARD_TIER_THRESHOLDS.silver,
    gold: CARD_TIER_THRESHOLDS.gold,
    elite: CARD_TIER_THRESHOLDS.elite,
    silverTop: CARD_TIER_THRESHOLDS.gold - 1,
    goldTop: CARD_TIER_THRESHOLDS.elite - 1,
  };
  const tiers: Tier[] = ["bronze", "silver", "gold", "diamond"];
  const rule: Record<Tier, string> = {
    bronze: labels.tierRules.bronze,
    silver: labels.tierRules.silver,
    gold: labels.tierRules.gold,
    diamond: labels.tierRules.elite,
  };
  return tiers.map((tier) => ({
    tone: TIER_TONE[tier],
    name: TIER_LABEL[tier],
    bars: TIER_BARS[tier],
    rule: fill(rule[tier], t),
  }));
}
