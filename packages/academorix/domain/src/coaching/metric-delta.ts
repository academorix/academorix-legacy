/** What a figure counts: a plain number, a share held as a fraction (0.42 = 42 %), or integer minor units. */
export type MetricDeltaKind = "count" | "percent" | "money";

/** Which way is good news: more of it, less of it, or neither (a neutral tone). */
export type MetricGoodWhen = "up" | "down" | "neither";

export interface MetricDelta {
  /**
   * The change, rounded to a whole number: percentage points for a `percent` figure, otherwise the
   * relative change in whole percent (so `diff` is never a money or count amount).
   */
  diff: number;
  /** The change before rounding: points as a fraction for `percent`, else the relative change (0.25 = +25 %). */
  change: number;
  /** The sign of `diff`; a change that rounds to 0 is `flat`. */
  direction: "up" | "down" | "flat";
  /** `up` is good news, `down` is bad news, `neutral` is neither (flat, or `goodWhen` is `neither`). */
  tone: "up" | "down" | "neutral";
}

/**
 * A figure's change against the previous period, as numbers only: apps format the text in the user's
 * language and map the tone to their own chip. Null when there is nothing to compare: a missing or
 * non-finite value, or a `count` / `money` change from zero (no meaningful percentage).
 */
export function metricDelta(
  figure: { value: number | null | undefined; previous: number | null | undefined },
  kind: MetricDeltaKind = "count",
  goodWhen: MetricGoodWhen = "up",
): MetricDelta | null {
  const { value, previous } = figure;
  if (value == null || previous == null) return null;
  if (!Number.isFinite(value) || !Number.isFinite(previous)) return null;
  let change: number;
  if (kind === "percent") {
    change = value - previous;
  } else {
    if (previous === 0) return null;
    change = (value - previous) / Math.abs(previous);
  }
  // `+ 0` turns a rounded -0 into 0, so a change that rounds away reads as flat.
  const diff = Math.round(change * 100) + 0;
  const direction = diff > 0 ? "up" : diff < 0 ? "down" : "flat";
  const tone =
    direction === "flat" || goodWhen === "neither"
      ? "neutral"
      : (direction === "up") === (goodWhen === "up")
        ? "up"
        : "down";
  return { diff, change, direction, tone };
}
