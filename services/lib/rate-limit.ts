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

/** The one message every public limit answers with (clients key their copy off the code). */
export const RATE_LIMITED = "too many attempts; try again later";

type HeaderBag = Record<string, string | string[] | undefined>;

/**
 * The client IP in a header bag (first X-Forwarded-For hop, else X-Real-IP), or "unknown".
 * For `api.raw` handlers, which hold the Node request's headers.
 */
export function clientIpFrom(headers: HeaderBag): string {
  const pick = (name: string) => {
    const v = headers[name] ?? headers[name.toLowerCase()];
    return Array.isArray(v) ? v[0] : v;
  };
  const fwd = pick("x-forwarded-for")?.split(",")[0]?.trim();
  return fwd || pick("x-real-ip")?.trim() || "unknown";
}

/** The caller's IP (first X-Forwarded-For hop, else X-Real-IP), or "unknown". */
export function clientIp(): string {
  const req = currentRequest();
  return clientIpFrom(req && req.type === "api-call" ? req.headers : {});
}

/**
 * Whether a limit keyed on `ip` should be skipped: in `encore test` calls carry no client
 * address ("unknown" for every test), so IP counters are skipped there — each rule is tested
 * with an explicit address instead.
 */
export const skipIp = (ip: string) => ip === "unknown" && appMeta().environment.type === "test";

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

export interface RateLimitDecision {
  allowed: boolean;
  /** Seconds until the current window ends (0 when allowed). */
  retryAfter: number;
}

/**
 * Count one hit on `value` under `rule` and decide. Fails open when the cache errors (a Redis
 * outage must not lock everyone out of sign-up), but says so in the log: a silently skipped
 * hit is otherwise indistinguishable from "under the limit".
 */
export async function consume(
  counter: IntKeyspace<RateLimitKey>,
  rule: RateLimitRule,
  value: string,
  now = Date.now(),
): Promise<RateLimitDecision> {
  let n: number;
  try {
    n = await counter.increment(rateLimitKey(rule, value, now), 1);
  } catch (err) {
    warn("rate limit: cache unavailable, request let through", {
      bucket: rule.bucket,
      error: err instanceof Error ? err.message : String(err),
    });
    return { allowed: true, retryAfter: 0 };
  }
  if (n <= rule.max) return { allowed: true, retryAfter: 0 };
  const windowEnd = (Math.floor(now / rule.windowMs) + 1) * rule.windowMs;
  return { allowed: false, retryAfter: Math.max(1, Math.ceil((windowEnd - now) / 1000)) };
}

/** Count one hit on `value` under `rule`; `resource_exhausted` over the limit (fails open). */
export async function hit(
  counter: IntKeyspace<RateLimitKey>,
  rule: RateLimitRule,
  value: string,
  now = Date.now(),
): Promise<void> {
  if (!(await consume(counter, rule, value, now)).allowed)
    throw APIError.resourceExhausted(RATE_LIMITED);
}

/**
 * Whether `value` has already spent `rule`'s allowance this window, without counting a hit.
 * For miss-only limits: a token lookup counts only its misses, so a guesser is slowed while
 * valid links fetched through a shared egress (the landing Worker, a calendar provider's
 * fetchers) are not. A cache error reads as "not spent" (best effort, like `hit`).
 */
export async function spent(
  counter: IntKeyspace<RateLimitKey>,
  rule: RateLimitRule,
  value: string,
  now = Date.now(),
): Promise<boolean> {
  try {
    return ((await counter.get(rateLimitKey(rule, value, now))) ?? 0) >= rule.max;
  } catch {
    return false;
  }
}

/** Count one miss on `value` under `rule` (see `spent`). Never throws. */
export async function countMiss(
  counter: IntKeyspace<RateLimitKey>,
  rule: RateLimitRule,
  value: string,
  now = Date.now(),
): Promise<void> {
  await consume(counter, rule, value, now);
}

/** Count one hit for the caller's IP (skipped for the address-less calls of `encore test`). */
export async function hitIp(
  counter: IntKeyspace<RateLimitKey>,
  rule: RateLimitRule,
  now = Date.now(),
): Promise<void> {
  const ip = clientIp();
  if (skipIp(ip)) return;
  await hit(counter, rule, ip, now);
}
