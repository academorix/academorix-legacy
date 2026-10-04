import { createHash } from "node:crypto";

import { APIError } from "encore.dev/api";
import { IntKeyspace, expireInHours } from "encore.dev/storage/cache";

import { cluster } from "../lib/cache-cluster";
import { clientIp } from "../lib/rate-limit";

/*
 * Rate limits for the public (no sign-in) registration link: a counter per (tenant, operation,
 * client IP hash, window) in the cache. The IP is never stored — only a SHA-256 of it salted
 * with the tenant. Best effort: if the cache is unavailable the request goes through (the
 * Idempotency-Key still dedupes double submits).
 */

export const publicRequestCounter = new IntKeyspace<{
  tenant: string;
  op: string;
  ip: string;
  window: string;
}>(cluster, {
  keyPattern: "people/public/:tenant/:op/:ip/:window",
  defaultExpiry: expireInHours(2),
});

export const PUBLIC_LIMITS = {
  /** Registration options (the form's teams / windows): 60 reads per hour per network. */
  options: { max: 60, windowMs: 3_600_000 },
  /** Submitted registrations: 10 per hour per network. */
  submit: { max: 10, windowMs: 3_600_000 },
} as const;

export { clientIp };

export const ipHash = (tenantId: string, ip: string) =>
  createHash("sha256").update(`${tenantId}:${ip}`).digest("hex").slice(0, 32);

/** Count this request; `resource_exhausted` over the limit. */
export async function limitPublic(
  tenantId: string,
  op: keyof typeof PUBLIC_LIMITS,
  now = Date.now(),
): Promise<void> {
  const limit = PUBLIC_LIMITS[op];
  const key = {
    tenant: tenantId,
    op,
    ip: ipHash(tenantId, clientIp()),
    window: String(Math.floor(now / limit.windowMs)),
  };
  let count: number;
  try {
    count = await publicRequestCounter.increment(key, 1);
  } catch {
    return; // cache down: allow (best effort)
  }
  if (count > limit.max)
    throw APIError.resourceExhausted(
      "Too many requests from your network — please try again later",
    );
}
