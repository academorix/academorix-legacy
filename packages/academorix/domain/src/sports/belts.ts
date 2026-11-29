/**
 * Belt progression for graded sports. The belt order is the registry's own select options
 * (e.g. karate's `belt` attribute) — this file never names a sport or a belt. Stripes are
 * the steps inside a belt; a student with every stripe is ready for the next grading.
 */

export interface BeltProgress {
  belt: string | null;
  /** 0-based position in the order; -1 when no belt is recorded. */
  index: number;
  /** Number of belts in the order. */
  of: number;
  stripes: number;
  maxStripes: number;
  next: string | null;
  /** True at the top belt. */
  isTop: boolean;
  /** Every stripe earned on a belt that has a next belt. */
  readyToGrade: boolean;
  /** Overall progression 0–1 across belts and stripes (white, no stripes = 0; top belt = 1). */
  fraction: number;
}

function clampStripes(stripes: unknown, maxStripes: number): number {
  const n = typeof stripes === "number" && Number.isFinite(stripes) ? Math.floor(stripes) : 0;
  return Math.max(0, Math.min(maxStripes, n));
}

/** Where a student stands in `order`, given the recorded belt and stripe count. */
export function beltProgress(
  order: readonly string[],
  belt: unknown,
  stripes: unknown,
  maxStripes: number,
): BeltProgress {
  const index = typeof belt === "string" ? order.indexOf(belt) : -1;
  const s = index < 0 ? 0 : clampStripes(stripes, maxStripes);
  const isTop = index >= 0 && index === order.length - 1;
  const next =
    index >= 0 && !isTop ? (order[index + 1] ?? null) : index < 0 ? (order[0] ?? null) : null;
  const steps = Math.max(1, order.length - 1);
  const within = maxStripes > 0 && !isTop ? s / (maxStripes + 1) : 0;
  const fraction = index < 0 ? 0 : Math.min(1, (index + within) / steps);
  return {
    belt: index >= 0 ? (belt as string) : null,
    index,
    of: order.length,
    stripes: s,
    maxStripes,
    next,
    isTop,
    readyToGrade: index >= 0 && !isTop && s >= maxStripes,
    fraction: Math.round(fraction * 1000) / 1000,
  };
}

/** The belt after `belt`, or null at the top (or when `belt` isn't in the order). */
export function nextBelt(order: readonly string[], belt: string): string | null {
  const i = order.indexOf(belt);
  return i >= 0 && i < order.length - 1 ? (order[i + 1] ?? null) : null;
}

/**
 * The record after a stripe is awarded: one more stripe, capped at `maxStripes`.
 * Returns null when already capped (grade instead).
 */
export function awardStripe(
  order: readonly string[],
  belt: string,
  stripes: number,
  maxStripes: number,
): { belt: string; stripes: number } | null {
  const p = beltProgress(order, belt, stripes, maxStripes);
  if (p.index < 0 || p.stripes >= maxStripes) return null;
  return { belt, stripes: p.stripes + 1 };
}

/**
 * The record after passing a grading: the next belt with zero stripes.
 * Why it can't happen, as a string, when the student isn't ready or is at the top.
 */
export function passGrading(
  order: readonly string[],
  belt: string,
  stripes: number,
  maxStripes: number,
): { belt: string; stripes: 0 } | string {
  const p = beltProgress(order, belt, stripes, maxStripes);
  if (p.index < 0) return `"${belt}" is not a belt in this sport`;
  if (p.isTop) return `${belt} is the top belt`;
  if (!p.readyToGrade)
    return `Needs ${maxStripes - p.stripes} more stripe${maxStripes - p.stripes === 1 ? "" : "s"} before grading`;
  return { belt: p.next!, stripes: 0 };
}
