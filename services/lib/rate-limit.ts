import { createHash } from "node:crypto";

import { appMeta, currentRequest } from "encore.dev";
import { APIError } from "encore.dev/api";
import { warn } from "encore.dev/log";
import type { IntKeyspace } from "encore.dev/storage/cache";

/*
 * Fixed-window rate limits for public (no sign-in) endpoints, over a service's own IntKeyspace
 * (declared in that service's cache.ts, key pattern `…/:bucket/:key/:window`). The raw IP or
 * email is never stored: only a salted SHA-256 of it. Best effort: when the cache is down the
 * request goes through.
 */

export interface RateLimitKey {
  bucket: string;
  key: string;
  window: string;
}

export interface RateLimitRule {
  /** Names the counter (e.g. `signup-ip`). */
  bucket: string;
  max: number;
  windowMs: number;
}

/** The caller's IP (first X-Forwarded-For hop, else X-Real-IP), or "unknown". */
export function clientIp(): string {
  const req = currentRequest();
  const headers = req && req.type === "api-call" ? req.headers : {};
  const pick = (name: string) => {
    const v = headers[name] ?? headers[name.toLowerCase()];
    return Array.isArray(v) ? v[0] : v;
  };
  const fwd = pick("x-forwarded-for")?.split(",")[0]?.trim();
  return fwd || pick("x-real-ip")?.trim() || "unknown";
}

export const hashed = (bucket: string, value: string) =>
  createHash("sha256").update(`${bucket}:${value}`).digest("hex").slice(0, 32);

/** The counter key `value` is counted under for `rule` at `now` (exported for tests). */
export function rateLimitKey(rule: RateLimitRule, value: string, now = Date.now()): RateLimitKey {
  return {
    bucket: rule.bucket,
    key: hashed(rule.bucket, value),
    window: String(Math.floor(now / rule.windowMs)),
  };
}

/**
 * Count one hit on `value` under `rule`; `resource_exhausted` over the limit. Fails open when
 * the cache errors (a Redis outage must not lock everyone out of sign-up), but says so in the
 * log: a silently skipped hit is otherwise indistinguishable from "under the limit".
 */
export async function hit(
  counter: IntKeyspace<RateLimitKey>,
  rule: RateLimitRule,
  value: string,
  now = Date.now(),
): Promise<void> {
  let n: number;
  try {
    n = await counter.increment(rateLimitKey(rule, value, now), 1);
  } catch (err) {
    warn("rate limit: cache unavailable, request let through", {
      bucket: rule.bucket,
      error: err instanceof Error ? err.message : String(err),
    });
    return;
  }
  if (n > rule.max) throw APIError.resourceExhausted("too many attempts; try again later");
}

/**
 * Count one hit for the caller's IP. In `encore test` calls carry no client address ("unknown"
 * for every test), so the IP counter is skipped there — the rule itself is tested with an
 * explicit address through `hit`.
 */
export async function hitIp(
  counter: IntKeyspace<RateLimitKey>,
  rule: RateLimitRule,
  now = Date.now(),
): Promise<void> {
  const ip = clientIp();
  if (ip === "unknown" && appMeta().environment.type === "test") return;
  await hit(counter, rule, ip, now);
}
