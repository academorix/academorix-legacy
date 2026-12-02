import type { AthleteAssessment, GoalView } from "@academorix/api";
import {
  SKILL_CATEGORIES,
  skillCategoryOf,
  type AttributeDef,
  type SkillCategory,
  type TrendDirection,
} from "@academorix/domain";

/*
 * Pure rules for the skills taxonomy on Development › Progress (spec 051 plan §29–30): the
 * targets come from the athlete's own goals (the server's numbers, hidden for a young athlete's
 * family), and each rated attribute reads current / previous / change / target under its
 * category. No confidence or score is computed here.
 */

/** attribute key → target, from the athlete's current attribute goals (numbers shown only). */
export function skillTargets(
  goals: readonly Pick<GoalView, "status" | "target" | "numbersHidden">[],
) {
  const out: Record<string, number> = {};
  for (const g of goals) {
    if (g.numbersHidden || g.status !== "active") continue;
    const { attribute, target } = g.target;
    if (attribute && typeof target === "number") out[attribute] = target;
  }
  return out;
}

export interface AttributeReading {
  key: string;
  label: string;
  category: SkillCategory;
  current: number | null;
  previous: number | null;
  change: number | null;
  trend: TrendDirection;
  target: number | null;
  /** Latest comment-free flag: this assessment changed the attribute. */
  changedLast: boolean;
}

const isRated = (a: AttributeDef) => a.type === "rating" && !a.lowerIsBetter;

/** One reading per rated attribute, grouped by category (all four categories, always). */
export function attributeBreakdown(
  attributes: readonly AttributeDef[],
  assessments: readonly Pick<AthleteAssessment, "assessedAt" | "values" | "changed">[],
  targets: Readonly<Record<string, number>> = {},
): { category: SkillCategory; rows: AttributeReading[] }[] {
  const ordered = [...assessments].sort((a, b) => a.assessedAt.localeCompare(b.assessedAt));
  return SKILL_CATEGORIES.map((category) => ({
    category,
    rows: attributes
      .filter((a) => isRated(a) && skillCategoryOf(a) === category)
      .map((a): AttributeReading => {
        const series = ordered.flatMap((s) => {
          const v = s.values[a.key];
          return typeof v === "number" ? [v] : [];
        });
        const current = series.at(-1) ?? null;
        const previous = series.length >= 2 ? series.at(-2)! : null;
        const change = current !== null && previous !== null ? current - previous : null;
        return {
          key: a.key,
          label: a.label,
          category,
          current,
          previous,
          change,
          trend:
            change === null
              ? "insufficient"
              : change > 0
                ? "improving"
                : change < 0
                  ? "declining"
                  : "steady",
          target: a.key in targets ? targets[a.key]! : null,
          changedLast: ordered.at(-1)?.changed.includes(a.key) ?? false,
        };
      }),
  }));
}

/** Gap to target (target − current), null when either is missing; negative = past the target. */
export const gapToTarget = (current: number | null, target: number | null) =>
  current === null || target === null ? null : Math.round((target - current) * 10) / 10;
