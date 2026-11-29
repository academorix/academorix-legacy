/**
 * Personal bests, trends and the PB → player-card feed.
 *
 * A PB never writes the card. Like a Footbar suggestion, it becomes a *proposal* that the
 * athlete's coach approves; approval pre-fills the assessment and the coach saves it.
 */
import type { Iso } from "../core/ids";
import type { AttributeDef, AttributeValues, SportKey } from "../sports/sports";
import { isBetter, performanceTest, type PerformanceTestDef } from "./performance-tests";

export interface ResultPoint {
  testKey: string;
  value: number;
  recordedAt: Iso;
}

export interface PersonalBest {
  testKey: string;
  value: number;
  /** The previous best, or null for a first result (a baseline, not a PB). */
  previous: number | null;
  /** Absolute improvement in the test's unit (always ≥ 0), null for a baseline. */
  improvement: number | null;
  /** First ever result for this test — recorded as the baseline. */
  baseline: boolean;
}

/** The best value per test across a history (direction-aware). */
export function bestByTest(history: readonly ResultPoint[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const p of history) {
    const test = performanceTest(p.testKey);
    const cur = out.get(p.testKey);
    if (cur === undefined || isBetter(test, p.value, cur)) out.set(p.testKey, p.value);
  }
  return out;
}

/**
 * Which incoming results are personal bests against `history` (the athlete's earlier
 * results, not including the incoming ones). A tie is not a PB. When one batch holds two
 * results for the same test, only the best of them can be a PB. First-ever results come
 * back as `baseline: true` so a screen can say "First result" rather than "PB".
 */
export function detectPersonalBests(
  history: readonly ResultPoint[],
  incoming: readonly { testKey: string; value: number }[],
): PersonalBest[] {
  const bests = bestByTest(history);
  const bestIncoming = new Map<string, number>();
  for (const r of incoming) {
    const test = performanceTest(r.testKey);
    const cur = bestIncoming.get(r.testKey);
    if (cur === undefined || isBetter(test, r.value, cur)) bestIncoming.set(r.testKey, r.value);
  }
  const out: PersonalBest[] = [];
  for (const [testKey, value] of bestIncoming) {
    const test = performanceTest(testKey);
    const previous = bests.get(testKey) ?? null;
    if (previous === null) {
      out.push({ testKey, value, previous: null, improvement: null, baseline: true });
    } else if (isBetter(test, value, previous)) {
      out.push({
        testKey,
        value,
        previous,
        improvement: round(Math.abs(previous - value), test.decimals),
        baseline: false,
      });
    }
  }
  return out;
}

const round = (n: number, decimals: number) => {
  const f = 10 ** decimals;
  return Math.round(n * f) / f;
};

// --- trends -------------------------------------------------------------------------------------

export type TrendDirection = "improving" | "steady" | "declining" | "insufficient";

export interface Trend {
  direction: TrendDirection;
  /** First → latest change, as a performance percentage (+ = better), null when < 2 points. */
  changePct: number | null;
  first: number | null;
  latest: number | null;
  points: number;
}

/** Changes smaller than this (in %) read as "steady". */
export const TREND_STEADY_PCT = 2;

/**
 * The trend of one test over time: least-squares slope across the series, reported as the
 * fitted change from the first to the last date, in performance terms (faster = +).
 */
export function trendOf(
  test: Pick<PerformanceTestDef, "lowerIsBetter">,
  points: readonly ResultPoint[],
): Trend {
  const sorted = [...points].sort((a, b) => a.recordedAt.localeCompare(b.recordedAt));
  const n = sorted.length;
  const first = sorted[0]?.value ?? null;
  const latest = sorted[n - 1]?.value ?? null;
  if (n < 2 || first === null)
    return { direction: "insufficient", changePct: null, first, latest, points: n };
  const xs = sorted.map((p) => Date.parse(p.recordedAt) / 86_400_000);
  const ys = sorted.map((p) => p.value);
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    num += (xs[i]! - mx) * (ys[i]! - my);
    den += (xs[i]! - mx) ** 2;
  }
  const slope = den === 0 ? 0 : num / den;
  const fittedChange = slope * (xs[n - 1]! - xs[0]!);
  const base = Math.abs(my) < 1e-9 ? 1 : Math.abs(my);
  const raw = (fittedChange / base) * 100 * (test.lowerIsBetter ? -1 : 1);
  const changePct = Math.round(raw * 10) / 10;
  const direction: TrendDirection =
    Math.abs(changePct) < TREND_STEADY_PCT ? "steady" : changePct > 0 ? "improving" : "declining";
  return { direction, changePct, first, latest, points: n };
}

// --- PB → player card -----------------------------------------------------------------------------

/** One rating suggestion never moves the card more than this (same cap as Footbar). */
export const PB_MAX_RATING_STEP = 5;

export interface CardFeedProposal {
  attribute: string;
  from: number | null;
  to: number;
  basis: string;
}

/** Rating implied by a norm percentile: P50 ≈ 60, P90 ≈ 82, P99 ≈ 87. */
export function ratingForPercentile(percentile: number): number {
  return Math.max(1, Math.min(99, Math.round(33 + percentile * 0.55)));
}

/**
 * What a PB proposes for the player card, or null when it proposes nothing:
 *  - a duration attribute (swim lane card) takes the new time when it beats the card's;
 *  - a rating attribute moves toward the rating the percentile implies, capped at
 *    `PB_MAX_RATING_STEP`, and only upwards.
 */
export function cardProposalForPb(input: {
  sportKey: SportKey;
  testKey: string;
  value: number;
  percentile: number | null;
  attributes: AttributeValues;
  attributeDefs: readonly AttributeDef[];
  basis: string;
}): CardFeedProposal | null {
  const test = performanceTest(input.testKey);
  const attribute = test.cardAttribute?.[input.sportKey];
  if (!attribute) return null;
  const def = input.attributeDefs.find((d) => d.key === attribute);
  if (!def) return null;
  const current = input.attributes[attribute];
  const from = typeof current === "number" ? current : null;
  if (def.type === "duration") {
    if (from !== null && from <= input.value) return null;
    return { attribute, from, to: input.value, basis: input.basis };
  }
  if (def.type === "rating") {
    if (input.percentile === null) return null;
    const target = ratingForPercentile(input.percentile);
    const start = from ?? target;
    if (from !== null && target <= from) return null;
    const to = from === null ? target : Math.min(target, start + PB_MAX_RATING_STEP);
    const clamped = Math.max(def.min ?? 1, Math.min(def.max ?? 99, to));
    if (from !== null && clamped <= from) return null;
    return { attribute, from, to: clamped, basis: input.basis };
  }
  return null;
}
