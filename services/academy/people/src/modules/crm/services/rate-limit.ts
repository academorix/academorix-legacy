import { IntKeyspace, expireInHours } from "encore.dev/storage/cache";

import { cluster } from "../../../../../../lib/cache-cluster";
import { warn } from "encore.dev/log";

import {
  clientIp,
  hit,
  rateLimitKey,
  skipIp,
  type RateLimitKey,
  type RateLimitRule,
} from "../../../../../../lib/rate-limit";

/*
 * Rate limits for the public (no sign-in) registration link, on the shared limiter
 * (lib/rate-limit.ts): per (academy, network) and, for a submission, per (academy, guardian
 * email) and per academy in total. Only salted hashes are stored. Best effort: if the cache is
 * unavailable the request goes through (the Idempotency-Key still dedupes double submits). The
 * one exception is the confirmation EMAIL to an unverified address (`publicEmailAllowed`): it
 * fails closed, because a cache outage must not let a form be used to mail strangers; the
 * registration itself is still accepted.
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
  /** …and 300 per hour per academy in total (whoever the network or the address). */
  submitTenant: { bucket: "reg-submit-tenant", max: 300, windowMs: HOUR },
  /** …and 5 per hour per guardian email. */
  submitEmail: { bucket: "reg-submit-email", max: 5, windowMs: HOUR },
  /** Confirmation emails to one destination address: 5 per hour across ALL academies. */
  emailDestination: { bucket: "reg-email-dest", max: 5, windowMs: HOUR },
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
  if (op === "submit") await hit(publicRequestCounter, PUBLIC_LIMITS.submitTenant, tenantId, now);
  const email = opts.email?.trim().toLowerCase();
  if (op === "submit" && email)
    await hit(publicRequestCounter, PUBLIC_LIMITS.submitEmail, `${tenantId}:${email}`, now);
}

/**
 * May a confirmation email go to this address from a public submission? Counts one per address
 * across every academy (so a victim's inbox is not flooded through many academies' forms).
 * FAILS CLOSED: a cache error answers false (the email is skipped, the registration stands).
 */
export async function publicEmailAllowed(email: string, now = Date.now()): Promise<boolean> {
  const rule = PUBLIC_LIMITS.emailDestination;
  try {
    const n = await publicRequestCounter.increment(
      rateLimitKey(rule, email.trim().toLowerCase(), now),
      1,
    );
    return n <= rule.max;
  } catch (err) {
    warn("registration: email cap unavailable, confirmation skipped", {
      error: err instanceof Error ? err.constructor.name : "error",
    });
    return false;
  }
}
