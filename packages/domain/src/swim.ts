/**
 * Swim times: formatting, parsing, personal bests, improvement and splits. Times are
 * seconds as numbers (hundredths precision); lower is better. Pure — no sport branching:
 * the lane card reads these through `SportConfig.card`.
 */

export type SwimStroke = "Freestyle" | "Backstroke" | "Breaststroke" | "Butterfly" | "IM";

export const SWIM_STROKES: readonly SwimStroke[] = [
  "Freestyle",
  "Backstroke",
  "Breaststroke",
  "Butterfly",
  "IM",
];

/** Rounds to hundredths without floating-point drift (31.415 → 31.42). */
function hundredths(seconds: number): number {
  return Math.round(seconds * 100 + Number.EPSILON) / 100;
}

/** "31.42" under a minute, "1:04.10" from a minute. Negative or non-finite → "—". */
export function formatSwimTime(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds) || seconds < 0)
    return "—";
  const total = Math.round(seconds * 100);
  const m = Math.floor(total / 6000);
  const rest = (total - m * 6000) / 100;
  return m > 0 ? `${m}:${rest.toFixed(2).padStart(5, "0")}` : rest.toFixed(2);
}

/** A signed difference: "-1.18" (faster) or "+0.40" (slower). */
export function formatSwimDelta(deltaSeconds: number): string {
  const d = hundredths(deltaSeconds);
  if (d === 0) return "±0.00";
  return `${d < 0 ? "-" : "+"}${formatSwimTime(Math.abs(d))}`;
}

/**
 * Parses "31.42", "1:04.10" or "1:04" into seconds. Returns null for anything else
 * (seconds ≥ 60 in the m:ss form, negative values, letters).
 */
export function parseSwimTime(input: string): number | null {
  const s = input.trim();
  const m = /^(?:(\d{1,2}):)?(\d{1,3})(?:\.(\d{1,2}))?$/.exec(s);
  if (!m) return null;
  const minutes = m[1] ? Number(m[1]) : 0;
  const secs = Number(m[2]);
  if (m[1] && (m[2]!.length !== 2 || secs >= 60)) return null;
  const frac = m[3] ? Number(m[3].padEnd(2, "0")) / 100 : 0;
  return hundredths(minutes * 60 + secs + frac);
}

/** True when `next` beats `previous` (lower is better); any time beats none. */
export function isPersonalBest(previous: number | null | undefined, next: number): boolean {
  if (!Number.isFinite(next) || next <= 0) return false;
  return previous === null || previous === undefined || next < previous;
}

/** The fastest time per event across a history of recorded values (ignores non-numbers). */
export function personalBests(
  history: readonly Readonly<Record<string, unknown>>[],
  events: readonly string[],
): Record<string, number | null> {
  const out: Record<string, number | null> = {};
  for (const e of events) {
    let best: number | null = null;
    for (const h of history) {
      const v = h[e];
      if (typeof v === "number" && v > 0 && (best === null || v < best)) best = v;
    }
    out[e] = best;
  }
  return out;
}

export interface SwimImprovement {
  /** Seconds saved; positive = faster. */
  seconds: number;
  /** Share of the previous time saved, 0–100 with one decimal. */
  percent: number;
}

/** Improvement from `previous` to `next`, or null when either is missing. */
export function swimImprovement(
  previous: number | null | undefined,
  next: number | null | undefined,
): SwimImprovement | null {
  if (typeof previous !== "number" || typeof next !== "number" || previous <= 0 || next <= 0)
    return null;
  const seconds = hundredths(previous - next);
  return { seconds, percent: Math.round((seconds / previous) * 1000) / 10 };
}

/**
 * Lap times from cumulative split readings (the timer's 25/50m marks):
 * [15.2, 31.4, 48.3] → [15.2, 16.2, 16.9]. Non-increasing readings return null.
 */
export function lapTimes(cumulative: readonly number[]): number[] | null {
  const out: number[] = [];
  let prev = 0;
  for (const c of cumulative) {
    if (!(c > prev)) return null;
    out.push(hundredths(c - prev));
    prev = c;
  }
  return out;
}

/** Average time per `per` metres for a swim of `distance` metres (e.g. pace per 25m). */
export function swimPace(total: number, distance: number, per = 25): number | null {
  if (!(total > 0) || !(distance > 0) || !(per > 0) || per > distance) return null;
  return hundredths((total / distance) * per);
}
