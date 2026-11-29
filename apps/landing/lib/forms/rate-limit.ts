/**
 * Rate limits for the public form endpoints, per client network and per submitted email.
 *
 * Two layers, both checked:
 *   - Cloudflare's Workers Rate Limiting binding (`FORMS_RATE_LIMITER`, wrangler.jsonc) — counted
 *     at the edge location across isolates; absent under `next dev` / Node, where it is skipped.
 *   - An in-memory fixed window per isolate / server process, which also gives the exact
 *     `Retry-After` (the binding only answers yes / no).
 * Keys are salted hashes; a raw address or email never reaches either store.
 */
const MAX_KEYS = 10_000;

export interface Rule {
  limit: number;
  windowMs: number;
}

/** Per network and form: 5 submissions per 10 minutes. */
export const IP_RULE: Rule = { limit: 5, windowMs: 10 * 60_000 };
/** Per email and form: 3 submissions per hour, whatever network they come from. */
export const EMAIL_RULE: Rule = { limit: 3, windowMs: 60 * 60_000 };
/** The binding's period (wrangler.jsonc `simple.period`), used as its Retry-After. */
const BINDING_PERIOD_S = 60;

const hits = new Map<string, { count: number; resetAt: number }>();

export interface RateResult {
  ok: boolean;
  retryAfter: number;
}

/** Workers Rate Limiting binding (the subset used here). */
export interface RateLimitBinding {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

/** Count one hit on `key` in this isolate's memory. */
export function rateLimit(key: string, rule: Rule = IP_RULE, now = Date.now()): RateResult {
  const cur = hits.get(key);
  if (!cur || cur.resetAt <= now) {
    if (hits.size >= MAX_KEYS) {
      for (const [k, v] of hits) if (v.resetAt <= now) hits.delete(k);
      if (hits.size >= MAX_KEYS) hits.clear();
    }
    hits.set(key, { count: 1, resetAt: now + rule.windowMs });
    return { ok: true, retryAfter: 0 };
  }
  cur.count += 1;
  return {
    ok: cur.count <= rule.limit,
    retryAfter: Math.max(1, Math.ceil((cur.resetAt - now) / 1000)),
  };
}

/**
 * Count `key` in both layers. The edge binding failing (outage, misconfiguration) is treated as
 * allowed: the in-memory layer still applies.
 */
export async function limitBoth(
  key: string,
  rule: Rule,
  binding: RateLimitBinding | null,
  now = Date.now(),
): Promise<RateResult> {
  const local = rateLimit(key, rule, now);
  if (!local.ok) return local;
  if (!binding) return local;
  try {
    const { success } = await binding.limit({ key });
    return success ? local : { ok: false, retryAfter: BINDING_PERIOD_S };
  } catch {
    return local;
  }
}

/** The edge binding when running on Cloudflare (OpenNext), else null. */
export async function edgeBinding(): Promise<RateLimitBinding | null> {
  try {
    const { getCloudflareContext } = await import("@opennextjs/cloudflare");
    const env = getCloudflareContext().env as { FORMS_RATE_LIMITER?: RateLimitBinding };
    return env.FORMS_RATE_LIMITER ?? null;
  } catch {
    return null;
  }
}

/** Test hook. */
export function resetRateLimit() {
  hits.clear();
}
