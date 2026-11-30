import { normalizeEmail } from "@academorix/identity";
import type { BetterAuthPlugin } from "better-auth";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { warn } from "encore.dev/log";
import type { IntKeyspace } from "encore.dev/storage/cache";

import {
  RATE_LIMITED,
  rateLimitKey,
  secondsLeft,
  spent,
  type RateLimitKey,
  type RateLimitRule,
} from "#lib/rate-limit";
import { db } from "../../../infra/database";
import { failureCode, raceToFloor } from "../../identity/functions/equal-timing.function";
import { sendAuthEmail } from "../../identity/services/mailer.service";

/*
 * Per-account lockout (backlog 7.13, gap audit G.30, §10.6). The per-address limits
 * (auth-rate-limit.ts) never stop an attacker who rotates addresses, so wrong passwords are also
 * counted per ACCOUNT: a fixed 15-minute window keyed on the hashed email (platform/service-kit/rate-limit.ts —
 * no address, no raw email stored). Past the threshold, password sign-in for that email answers
 * 429 `SIGN_IN_LOCKED` until the window ends; the step-up is a magic link or a passkey, which
 * still work. The owner gets one "sign-in attempts" email per window.
 *
 * Counted for every email alike, known or not, so a refusal says nothing about an account.
 * Fails open when the cache is down (like every other limit).
 */

const PATH = "/sign-in/email";

/** Machine code in the refusal body (clients map the 429 to `rate_limited`). */
export const SIGN_IN_LOCKED = "SIGN_IN_LOCKED";

// shortcut: N = 5 and step-up (not a hard lock) pending owner decision D-7 (REMAINING-TASKS
// owner ask 27); change `max` / the refusal here when it is decided.
export const SIGN_IN_LOCKOUT: RateLimitRule = {
  bucket: "auth-account-fail",
  max: 5,
  windowMs: 15 * 60_000,
};

/** Whether password sign-in for `email` is paused at `now`. */
export async function isLockedOut(
  counter: IntKeyspace<RateLimitKey>,
  email: string,
  now = Date.now(),
): Promise<boolean> {
  return spent(counter, SIGN_IN_LOCKOUT, normalizeEmail(email), now);
}

/** Count one wrong password for `email`; the window's count so far (0 when the cache is down). */
export async function recordFailedSignIn(
  counter: IntKeyspace<RateLimitKey>,
  email: string,
  now = Date.now(),
): Promise<number> {
  try {
    return await counter.increment(rateLimitKey(SIGN_IN_LOCKOUT, normalizeEmail(email), now), 1);
  } catch (err) {
    warn("sign-in lockout: cache unavailable, failure not counted", {
      error: err instanceof Error ? err.message : String(err),
    });
    return 0;
  }
}

/** The "sign-in attempts" email, only to an existing, verified account. Never throws. */
export async function sendLockoutEmail(email: string, now = Date.now()): Promise<void> {
  try {
    const user = await db.queryRow<{ email: string; name: string; emailVerified: boolean }>`
      SELECT email, name, "emailVerified" FROM "user" WHERE email = ${normalizeEmail(email)}`;
    if (!user?.emailVerified) return;
    await sendAuthEmail({
      kind: "sign_in_attempts",
      to: user.email,
      attempts: SIGN_IN_LOCKOUT.max,
      minutes: SIGN_IN_LOCKOUT.windowMs / 60_000,
      firstName: user.name.trim().split(/\s+/)[0] || null,
      dedupe: rateLimitKey(SIGN_IN_LOCKOUT, user.email, now).window,
    });
  } catch (e) {
    // A value-free code only: a mail provider's error text can carry the address (ACA-1042).
    warn("sign-in lockout email failed", { code: failureCode(e) });
  }
}

const emailOf = (body: unknown): string | null => {
  const e = (body as { email?: unknown } | null)?.email;
  return typeof e === "string" && e.trim() ? normalizeEmail(e) : null;
};

/** Better Auth plugin: refuse a locked email before the password check; count wrong passwords after. */
export function signInLockoutPlugin(
  counter: IntKeyspace<RateLimitKey>,
  enabled: boolean,
  onLocked: (email: string) => Promise<void> = sendLockoutEmail,
): BetterAuthPlugin {
  return {
    id: "academorix-sign-in-lockout",
    hooks: {
      before: [
        {
          matcher: (ctx) => enabled && ctx.path === PATH,
          handler: createAuthMiddleware(async (ctx) => {
            const email = emailOf(ctx.body);
            if (!email || !(await isLockedOut(counter, email))) return;
            throw new APIError(
              "TOO_MANY_REQUESTS",
              { code: SIGN_IN_LOCKED, message: RATE_LIMITED },
              { "retry-after": String(secondsLeft(SIGN_IN_LOCKOUT)) },
            );
          }),
        },
      ],
      after: [
        {
          matcher: (ctx) => enabled && ctx.path === PATH,
          handler: createAuthMiddleware(async (ctx) => {
            // Only a wrong password (401); unverified (403), locked (429) etc. are not counted.
            const status = (ctx.context.returned as { statusCode?: unknown } | undefined)
              ?.statusCode;
            if (status !== 401) return;
            const email = emailOf(ctx.body);
            if (!email) return;
            const started = Date.now();
            if ((await recordFailedSignIn(counter, email)) === SIGN_IN_LOCKOUT.max)
              // The warning email goes to an account only; the fifth wrong try answers at the same floor for a known
              // and an unknown address (equal-timing.ts, ACA-1042), whatever the lookup and the send took.
              await raceToFloor(onLocked(email), started);
          }),
        },
      ],
    },
  };
}
