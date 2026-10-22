import { IntKeyspace, expireInHours } from "encore.dev/storage/cache";

import { cluster } from "../../lib/cache-cluster";
import { clientIp, hit, skipIp, type RateLimitKey, type RateLimitRule } from "../../lib/rate-limit";

/*
 * Rate limits for the public (no sign-in) registration link, on the shared limiter
 * (lib/rate-limit.ts): per (academy, network) and, for a submission, per (academy, guardian
 * email). Only salted hashes are stored. Best effort: if the cache is unavailable the request
 * goes through (the Idempotency-Key still dedupes double submits).
 */

export const publicRequestCounter = new IntKeyspace<RateLimitKey>(cluster, {
  keyPattern: "people/public/:bucket/:key/:window",
  defaultExpiry: expireInHours(2),
});

const HOUR = 3_600_000;

export const PUBLIC_LIMITS = {
  /** Registration options (the form's teams / windows): 60 reads per hour per network. */
  options: { bucket: "reg-options-ip", max: 60, windowMs: HOUR },
  /** Submitted registrations: 10 per hour per network… */
  submit: { bucket: "reg-submit-ip", max: 10, windowMs: HOUR },
  /** …and 5 per hour per guardian email. */
  submitEmail: { bucket: "reg-submit-email", max: 5, windowMs: HOUR },
  /** Family invite previews (/join/:token): 30 per hour per network — a token is unguessable. */
  invite: { bucket: "invite-preview-ip", max: 30, windowMs: HOUR },
  /** Lead unsubscribe links (crm/lead-unsubscribe.ts): 30 per hour per network. */
  leadUnsubscribe: { bucket: "lead-unsubscribe-ip", max: 30, windowMs: HOUR },
} as const satisfies Record<string, RateLimitRule>;

/** Count this request; `resource_exhausted` (429 + Retry-After) over a limit. */
export async function limitPublic(
  tenantId: string,
  op: "options" | "submit" | "invite",
  opts: { ip?: string; email?: string | null; now?: number } = {},
): Promise<void> {
  const ip = opts.ip ?? clientIp();
  const now = opts.now ?? Date.now();
  if (!skipIp(ip)) await hit(publicRequestCounter, PUBLIC_LIMITS[op], `${tenantId}:${ip}`, now);
  const email = opts.email?.trim().toLowerCase();
  if (op === "submit" && email)
    await hit(publicRequestCounter, PUBLIC_LIMITS.submitEmail, `${tenantId}:${email}`, now);
}
