import type { Backoff, Duration } from "../contracts";

const UNIT_MS = { ms: 1, s: 1_000, m: 60_000, h: 3_600_000, d: 86_400_000 } as const;

/** Milliseconds in a duration (`"10m"` → 600000). Throws on a malformed or negative value. */
export function toMs(d: Duration): number {
  if (typeof d === "number") {
    if (!Number.isFinite(d) || d < 0) throw new Error(`workflows: bad duration ${d}`);
    return Math.trunc(d);
  }
  const m = /^(\d+(?:\.\d+)?)(ms|s|m|h|d)$/.exec(d);
  if (!m) throw new Error(`workflows: bad duration "${d}" (use 500ms, 30s, 10m, 2h or 1d)`);
  return Math.round(Number(m[1]) * UNIT_MS[m[2] as keyof typeof UNIT_MS]);
}

/**
 * The wait before retry number `retry` (1 = the first retry). Exponential doubles the interval
 * each time; both are capped. No jitter: the claim (`SKIP LOCKED`) already spreads workers, and a
 * deterministic schedule keeps the console's "next attempt at" honest.
 */
export function retryDelay(
  retry: number,
  opts: { interval: Duration; backoff: Backoff; max: Duration },
): number {
  const base = toMs(opts.interval);
  const cap = toMs(opts.max);
  if (opts.backoff === "fixed") return Math.min(base, cap);
  const n = Math.max(1, Math.trunc(retry));
  // 2^(n-1) overflows to Infinity long before it matters; the cap keeps it finite.
  return Math.min(base * 2 ** (n - 1), cap);
}

export function addMs(at: Date, ms: number): Date {
  return new Date(at.getTime() + ms);
}
