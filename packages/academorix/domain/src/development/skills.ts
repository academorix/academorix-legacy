/**
 * Development skills taxonomy — every attribute belongs to one of four categories, and a
 * profile reads current / previous / target / trend / history per category.
 * Pure: the service feeds it assessments (any order) and goal targets.
 */
import type { Iso } from "../ids";
import type { AttributeDef, AttributeValues } from "../sports";
import { TREND_STEADY_PCT, type TrendDirection } from "./personal-bests";

export const SKILL_CATEGORIES = ["technical", "tactical", "physical", "mental"] as const;
export type SkillCategory = (typeof SKILL_CATEGORIES)[number];

/** Attributes that don't say otherwise are technical. */
export const skillCategoryOf = (a: Pick<AttributeDef, "skillCategory">): SkillCategory =>
  a.skillCategory ?? "technical";

export interface SkillAssessment {
  at: Iso;
  values: AttributeValues;
}

export interface SkillCategoryProfile {
  category: SkillCategory;
  /** Mean of the category's rated attributes in the latest assessment, null when none rated. */
  current: number | null;
  /** Same mean in the assessment before the latest. */
  previous: number | null;
  /** Mean of the targets set on this category's attributes, null when none. */
  target: number | null;
  trend: TrendDirection;
  /** Oldest first: one point per assessment that rated this category. */
  history: { at: Iso; value: number }[];
}

const mean = (xs: number[]): number | null =>
  xs.length === 0 ? null : Math.round((xs.reduce((s, n) => s + n, 0) / xs.length) * 10) / 10;

/** Only ratings where higher is better; times and counts have no common scale. */
function rated(attrs: readonly AttributeDef[], values: AttributeValues): number | null {
  return mean(
    attrs
      .filter((a) => a.type === "rating" && !a.lowerIsBetter)
      .map((a) => values[a.key])
      .filter((v): v is number => typeof v === "number"),
  );
}

/** One entry per category (all four, always), from a sport's attributes. */
export function skillProfile(
  attributes: readonly AttributeDef[],
  assessments: readonly SkillAssessment[],
  targets: Readonly<Record<string, number>> = {},
): SkillCategoryProfile[] {
  const ordered = [...assessments].sort((a, b) => a.at.localeCompare(b.at));
  return SKILL_CATEGORIES.map((category) => {
    const attrs = attributes.filter((a) => skillCategoryOf(a) === category);
    const history = ordered.flatMap((s) => {
      const value = rated(attrs, s.values);
      return value === null ? [] : [{ at: s.at, value }];
    });
    const first = history[0]?.value ?? null;
    const current = history[history.length - 1]?.value ?? null;
    const previous = history[history.length - 2]?.value ?? null;
    let trend: TrendDirection = "insufficient";
    if (history.length >= 2 && first !== null && current !== null && first !== 0) {
      const pct = ((current - first) / first) * 100;
      trend =
        pct > TREND_STEADY_PCT ? "improving" : pct < -TREND_STEADY_PCT ? "declining" : "steady";
    }
    return {
      category,
      current,
      previous,
      target: mean(attrs.flatMap((a) => (a.key in targets ? [targets[a.key]!] : []))),
      trend,
      history,
    };
  });
}
