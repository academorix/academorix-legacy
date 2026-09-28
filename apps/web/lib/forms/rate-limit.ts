/**
 * In-memory fixed-window rate limit for the public form endpoints. Per isolate / per server
 * process only — good enough to blunt a burst from one client, not a distributed guarantee.
 * Replace with a shared store (Workers rate-limit binding or KV) before relying on it.
 */
const WINDOW_MS = 10 * 60_000;
const LIMIT = 5;
const MAX_KEYS = 10_000;

const hits = new Map<string, { count: number; resetAt: number }>();

export interface RateResult {
  ok: boolean;
  retryAfter: number;
}

export function rateLimit(key: string, now = Date.now()): RateResult {
  const cur = hits.get(key);
  if (!cur || cur.resetAt <= now) {
    if (hits.size >= MAX_KEYS) {
      for (const [k, v] of hits) if (v.resetAt <= now) hits.delete(k);
      if (hits.size >= MAX_KEYS) hits.clear();
    }
    hits.set(key, { count: 1, resetAt: now + WINDOW_MS });
    return { ok: true, retryAfter: 0 };
  }
  cur.count += 1;
  return { ok: cur.count <= LIMIT, retryAfter: Math.ceil((cur.resetAt - now) / 1000) };
}

/** Test hook. */
export function resetRateLimit() {
  hits.clear();
}
