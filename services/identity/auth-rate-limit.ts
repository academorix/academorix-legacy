import type { IncomingHttpHeaders } from "node:http";

import type { BetterAuthRateLimitOptions } from "better-auth";
import type { IntKeyspace } from "encore.dev/storage/cache";

import { clientIpFrom, consume, type RateLimitKey } from "../lib/rate-limit";

/*
 * Better Auth's own limiter (`/auth/*`: sign-in, magic link, 2FA, passkeys, social) on the
 * shared cache instead of its default per-process memory, and keyed on the address the rest of
 * the backend uses.
 *
 *   - Storage: Better Auth's memory store counts per Encore instance, so N instances allow N
 *     times the limit. `authRateLimitStorage` counts in the cluster cache (hashed keys).
 *   - Address: Better Auth trusts a forwarded header only when it holds one hop (or a
 *     configured proxy list). Behind the gateway the chain has several, so every caller would
 *     fall into ONE shared "no-trusted-ip" bucket per path — a handful of sign-ins a minute
 *     for the whole platform. `stampClientIp` writes the address (`clientIpFrom`, the same
 *     first-hop rule as every other public limit) into a header Better Auth reads instead.
 */

/** The header Better Auth reads the client address from (`advanced.ipAddress`). */
export const CLIENT_IP_HEADER = "x-academorix-client-ip";

type Storage = NonNullable<BetterAuthRateLimitOptions["customStorage"]>;

/** Better Auth's rate-limit store over an IntKeyspace (fixed windows, fails open). */
export function authRateLimitStorage(counter: IntKeyspace<RateLimitKey>): Storage {
  return {
    async consume(key, rule) {
      const d = await consume(
        counter,
        { bucket: `auth-${rule.window}s`, max: rule.max, windowMs: rule.window * 1000 },
        key,
      );
      return { allowed: d.allowed, retryAfter: d.allowed ? null : d.retryAfter };
    },
  };
}

/**
 * Replace any client-sent `CLIENT_IP_HEADER` with the resolved address (or drop it when there
 * is none), so a caller can never pick its own bucket through that header.
 */
export function stampClientIp(headers: IncomingHttpHeaders): void {
  const ip = clientIpFrom(headers);
  if (ip === "unknown") delete headers[CLIENT_IP_HEADER];
  else headers[CLIENT_IP_HEADER] = ip;
}
