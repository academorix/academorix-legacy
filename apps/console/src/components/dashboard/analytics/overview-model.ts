/*
 * Pure helpers of the Analytics overview page (R1-102): the lead funnel as chart rows, whether
 * there is anything to draw, and each source's share of won leads. Structural types, no imports,
 * so a node:test file can run it directly. No thresholds: a figure is shown as the server sent it.
 */

export interface FunnelStepLike {
  id: string;
  /** English fallback from the domain; the screen names a step through its own key. */
  label: string;
  reached: number;
  /** reached / the previous step's reached; null for the first step or after an empty one. */
  conversion: number | null;
}

export interface SourceLike {
  source: string;
  leads: number;
  won: number;
}

export interface FunnelChartRow {
  [key: string]: string | number;
  step: string;
  reached: number;
}

/** One bar per funnel step, in funnel order; the name is the caller's (translated). */
export function funnelChartRows(
  steps: readonly FunnelStepLike[],
  name: (step: FunnelStepLike) => string,
): FunnelChartRow[] {
  return steps.map((s) => ({ step: name(s), reached: s.reached }));
}

/** True when at least one lead reached any step (an all-zero funnel is an empty state). */
export function hasFunnelFigures(steps: readonly FunnelStepLike[]): boolean {
  return steps.some((s) => s.reached > 0);
}

/** Leads in the first step and the ones that got to the last (the sentence under the chart). */
export function funnelEnds(steps: readonly FunnelStepLike[]): { leads: number; won: number } {
  return { leads: steps[0]?.reached ?? 0, won: steps[steps.length - 1]?.reached ?? 0 };
}

/** Won ÷ leads for one source, 0 to 1; null with no leads (nothing to divide). */
export function wonShare(row: SourceLike): number | null {
  return row.leads > 0 ? row.won / row.leads : null;
}

/** Most leads first, then by name so equal rows keep a stable order. */
export function sourceRows(sources: readonly SourceLike[]): SourceLike[] {
  return [...sources].sort((a, b) => b.leads - a.leads || a.source.localeCompare(b.source));
}
