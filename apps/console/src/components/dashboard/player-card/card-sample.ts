import {
  buildPlayerCard,
  cardConfig,
  sport,
  TIERS,
  type AttributeDef,
  type AttributeValues,
  type PlayerCardView,
  type Tier,
} from "@academorix/domain";

/*
 * CardStudio: illustrative cards for the academy's preview. Every value is made up from the
 * sport's own attribute set and card config (no sport is named here, the layout and the stats
 * come from `SportConfig.card`), and the athlete is a fictional one from the fixture cast: never a real child.
 */

/** An overall that lands inside each tier of the rating scale (65 / 75 / 85 thresholds). */
const OVERALL: Record<Tier, number> = { bronze: 55, silver: 70, gold: 80, diamond: 92 };
/** A grade progression (belt order) that lands inside each tier of the grade scale. */
const GRADE: Record<Tier, number> = { bronze: 0.1, silver: 0.4, gold: 0.7, diamond: 1 };

/** The tiers a sport's card shows, lowest first; one untiered sample for a sport with no tiers. */
export function sampleTiers(sportKey: string): readonly (Tier | null)[] {
  return cardConfig(sportKey).tiers.basis === "none" ? [null] : TIERS;
}

function valueFor(def: AttributeDef, tier: Tier | null, grade: number): number | string | boolean {
  // How far up its range the value sits, 0..1 (an untiered sample sits mid-range).
  const frac = tier === null ? 0.6 : Math.min(1, Math.max(0, (OVERALL[tier] - 40) / 55));
  switch (def.type) {
    case "rating":
      return tier === null ? 70 : OVERALL[tier];
    case "number": {
      const min = def.min ?? 0;
      const max = def.max ?? 100;
      return Math.round(min + (max - min) * frac);
    }
    case "duration": {
      // Times: lower is better, so a better tier is a shorter time.
      if (def.min !== undefined && def.max !== undefined)
        return Math.round((def.max - (def.max - def.min) * frac * 0.6) * 100) / 100;
      return Math.round((45 - 20 * frac) * 100) / 100;
    }
    case "select": {
      const options = def.options ?? [];
      if (options.length === 0) return "";
      return options[Math.round(grade * (options.length - 1))] ?? options[0]!;
    }
    case "boolean":
      return false;
  }
}

/** Attribute values for a sample athlete of `sportKey` whose card lands in `tier`. */
export function sampleValues(sportKey: string, tier: Tier | null): AttributeValues {
  const cfg = cardConfig(sportKey);
  const grade = tier === null ? 0.5 : GRADE[tier];
  const out: Record<string, number | string | boolean> = {};
  for (const def of sport(sportKey).attributeSet.attributes) {
    out[def.key] = valueFor(def, tier, def.key === cfg.grade?.attribute ? grade : 0);
  }
  // A graded sport: stripes within the belt, a level card: a level by the tier's progression.
  if (cfg.grade && cfg.grade.stripesAttribute)
    out[cfg.grade.stripesAttribute] = Math.min(cfg.grade.maxStripes, 2);
  if (cfg.layout === "level" && cfg.grade)
    out[cfg.grade.attribute] = Math.max(1, Math.round(grade * 10));
  return out;
}

/** The sample card for a sport and tier, with sample match numbers for the layouts that carry some. */
export function sampleCard(
  sportKey: string,
  tier: Tier | null,
  athlete: { firstName: string; lastName: string },
): PlayerCardView {
  const cfg = cardConfig(sportKey);
  return buildPlayerCard({
    sportKey,
    values: sampleValues(sportKey, tier),
    athlete,
    group: null,
    externals: {
      ladder: cfg.layout === "ladder" ? { rank: 3, of: 12 } : null,
      statLine:
        cfg.layout === "statLine"
          ? Object.fromEntries((cfg.line ?? []).map((d) => [d.key, d.unit === "%" ? 45 : 12]))
          : undefined,
    },
  });
}
