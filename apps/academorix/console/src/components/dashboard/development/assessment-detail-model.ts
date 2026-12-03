import type { AthleteAssessment } from "@academorix/api";
import {
  SKILL_CATEGORIES,
  skillCategoryOf,
  type AttributeDef,
  type AttributeValues,
  type SkillCategory,
  type SkillCategoryProfile,
  type TrendDirection,
} from "@academorix/domain";

import { gapToTarget } from "./skill-taxonomy-model";

/*
 * Pure rules for one assessment on Development › Assessments (spec 051 plan §28): where it sits
 * in the athlete's history for that sport, its scores against the assessment before and the
 * athlete's goal targets, and the recommendations that follow from those numbers. Every
 * recommendation carries the figures that explain it; nothing here invents a score, and a coach
 * decides what to work on. Only ratings where higher is better count (times and counts share no
 * scale), as in the skills taxonomy.
 */

type Row = Pick<AthleteAssessment, "id" | "sportKey" | "assessedAt" | "values">;

export interface AssessmentPlace<T extends Row> {
  assessment: T;
  /** The assessment before it in the same sport, null for the first one. */
  previous: T | null;
  /** The same sport's assessments, oldest first. */
  history: readonly T[];
  /** 1-based place in `history`. */
  position: number;
}

/** Find an assessment among an athlete's assessments and place it in its sport's history. */
export function placeAssessment<T extends Row>(
  all: readonly T[],
  id: string,
): AssessmentPlace<T> | null {
  const assessment = all.find((a) => a.id === id);
  if (!assessment) return null;
  const history = all
    .filter((a) => a.sportKey === assessment.sportKey)
    .sort((x, y) => x.assessedAt.localeCompare(y.assessedAt));
  const index = history.findIndex((a) => a.id === id);
  return {
    assessment,
    previous: index > 0 ? (history[index - 1] ?? null) : null,
    history,
    position: index + 1,
  };
}

export interface ScoreReading {
  key: string;
  label: string;
  category: SkillCategory;
  /** This assessment's rating, null when it left the attribute unrated. */
  current: number | null;
  /** The assessment before's rating. */
  previous: number | null;
  change: number | null;
  trend: TrendDirection;
  target: number | null;
  /** target − current; negative once the target is passed. */
  gap: number | null;
}

const isRated = (a: AttributeDef) => a.type === "rating" && !a.lowerIsBetter;
const numberOf = (values: AttributeValues | undefined, key: string) => {
  const v = values?.[key];
  return typeof v === "number" ? v : null;
};
const round1 = (n: number) => Math.round(n * 10) / 10;
const trendOf = (change: number | null): TrendDirection =>
  change === null ? "insufficient" : change > 0 ? "improving" : change < 0 ? "declining" : "steady";

/** Every rated attribute of the sport under its category (all four, always). */
export function scoreReadings(
  attributes: readonly AttributeDef[],
  assessment: Pick<AthleteAssessment, "values">,
  previous: Pick<AthleteAssessment, "values"> | null,
  targets: Readonly<Record<string, number>> = {},
): { category: SkillCategory; rows: ScoreReading[] }[] {
  return SKILL_CATEGORIES.map((category) => ({
    category,
    rows: attributes
      .filter((a) => isRated(a) && skillCategoryOf(a) === category)
      .map((a): ScoreReading => {
        const current = numberOf(assessment.values, a.key);
        const before = numberOf(previous?.values, a.key);
        const change = current !== null && before !== null ? round1(current - before) : null;
        const target = targets[a.key] ?? null;
        return {
          key: a.key,
          label: a.label,
          category,
          current,
          previous: before,
          change,
          trend: trendOf(change),
          target,
          gap: gapToTarget(current, target),
        };
      }),
  }));
}

const mean = (xs: readonly number[]): number | null =>
  xs.length === 0 ? null : round1(xs.reduce((s, n) => s + n, 0) / xs.length);

/**
 * Current vs previous vs target per category for this assessment: the mean of the category's
 * ratings in it, in the one before, and of the targets set on its attributes. The trend is the
 * direction against the assessment before.
 */
export function categoryComparison(
  groups: readonly { category: SkillCategory; rows: readonly ScoreReading[] }[],
  assessedAt: string,
  previousAt: string | null,
): SkillCategoryProfile[] {
  return groups.map(({ category, rows }) => {
    const current = mean(rows.flatMap((r) => (r.current === null ? [] : [r.current])));
    const previous = mean(rows.flatMap((r) => (r.previous === null ? [] : [r.previous])));
    const change = current !== null && previous !== null ? round1(current - previous) : null;
    return {
      category,
      current,
      previous,
      target: mean(rows.flatMap((r) => (r.target === null ? [] : [r.target]))),
      trend: trendOf(change),
      history: [
        ...(previous !== null && previousAt !== null ? [{ at: previousAt, value: previous }] : []),
        ...(current !== null ? [{ at: assessedAt, value: current }] : []),
      ],
    };
  });
}

export type Recommendation =
  | {
      kind: "reverse_decline";
      key: string;
      label: string;
      category: SkillCategory;
      current: number;
      previous: number;
      change: number;
    }
  | {
      kind: "close_gap";
      key: string;
      label: string;
      category: SkillCategory;
      current: number;
      target: number;
      gap: number;
    }
  | { kind: "rate_category"; category: SkillCategory }
  | {
      kind: "build_on_strength";
      key: string;
      label: string;
      category: SkillCategory;
      current: number;
    };

/** At most this many recommendations per assessment: a short list a coach can act on. */
export const RECOMMENDATION_LIMIT = 5;

/**
 * What the numbers point to, most pressing first:
 *   1. a rating that dropped since the assessment before (largest drop first);
 *   2. a rating still short of the athlete's goal target (largest gap first);
 *   3. a category the sport rates that this assessment left unrated;
 *   4. the strongest rating, to build on (only while the list has room).
 * An attribute appears once, under its most pressing reason.
 */
export function assessmentRecommendations(
  groups: readonly { category: SkillCategory; rows: readonly ScoreReading[] }[],
): Recommendation[] {
  const rows = groups.flatMap((g) => g.rows);
  const out: Recommendation[] = [];
  const listed = new Set<string>();

  const declines = rows
    .flatMap((r) =>
      r.current !== null && r.previous !== null && r.change !== null && r.change < 0
        ? [{ r, current: r.current, previous: r.previous, change: r.change }]
        : [],
    )
    .sort((a, b) => a.change - b.change);
  for (const d of declines) {
    out.push({
      kind: "reverse_decline",
      key: d.r.key,
      label: d.r.label,
      category: d.r.category,
      current: d.current,
      previous: d.previous,
      change: d.change,
    });
    listed.add(d.r.key);
  }

  const gaps = rows
    .flatMap((r) =>
      !listed.has(r.key) && r.current !== null && r.target !== null && r.gap !== null && r.gap > 0
        ? [{ r, current: r.current, target: r.target, gap: r.gap }]
        : [],
    )
    .sort((a, b) => b.gap - a.gap);
  for (const g of gaps) {
    out.push({
      kind: "close_gap",
      key: g.r.key,
      label: g.r.label,
      category: g.r.category,
      current: g.current,
      target: g.target,
      gap: g.gap,
    });
    listed.add(g.r.key);
  }

  for (const g of groups)
    if (g.rows.length > 0 && g.rows.every((r) => r.current === null))
      out.push({ kind: "rate_category", category: g.category });

  if (out.length < RECOMMENDATION_LIMIT) {
    let best: { r: ScoreReading; current: number } | null = null;
    for (const r of rows)
      if (!listed.has(r.key) && r.current !== null && (best === null || r.current > best.current))
        best = { r, current: r.current };
    if (best)
      out.push({
        kind: "build_on_strength",
        key: best.r.key,
        label: best.r.label,
        category: best.r.category,
        current: best.current,
      });
  }

  return out.slice(0, RECOMMENDATION_LIMIT);
}
