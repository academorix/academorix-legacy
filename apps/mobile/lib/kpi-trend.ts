/** A KPI's change vs the previous period, for HeroUI Pro `TrendChip` on `KpiCard`. */
export interface KpiTrend {
  direction: "up" | "down" | "neutral";
  /** Signed whole number, already formatted: "+3", "-2", "0". */
  delta: string;
}

/** A delta (e.g. percentage points) to a trend; null when there is nothing to compare. */
export function kpiTrend(delta: number | null): KpiTrend | null {
  if (delta === null || !Number.isFinite(delta)) return null;
  const n = Math.round(delta);
  return {
    direction: n > 0 ? "up" : n < 0 ? "down" : "neutral",
    delta: n > 0 ? `+${n}` : `${n}`,
  };
}
