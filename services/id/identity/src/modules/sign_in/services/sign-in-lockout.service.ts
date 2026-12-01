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
import { recordAccountChange } from "../../identity/actions/account-change";
import { failureCode, raceToFloor } from "../../identity/functions/equal-timing.function";
import { recordRefusedSignIn } from "./sign-in-alert.service";
import { wrongPasswordOutcome } from "../../identity/actions/sign-in-history-rule";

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

/** Who an account's wrong-password lines name: the system saw it (the typist is unknown). */
const SIGN_IN_SYSTEM = { system: "Academorix sign-in" } as const;

/**
 * Password sign-in paused for an account (ACA-2772: `sign_in.locked` in the account-event table):
 * the security event, the audit lines and the "sign-in attempts" email (verified accounts only, one
 * per window: keyed by the window). Nothing for an address without an account. Never throws.
 */
export async function sendLockoutEmail(email: string, now = Date.now()): Promise<void> {
  try {
    const user = await db.queryRow<{ id: string; email: string }>`
      SELECT id, email FROM "user" WHERE email = ${normalizeEmail(email)}`;
    if (!user) return;
    await recordAccountChange({
      event: "sign_in.locked",
      userUuid: user.id,
      dedupe: rateLimitKey(SIGN_IN_LOCKOUT, user.email, now).window,
      actor: SIGN_IN_SYSTEM,
      device: null,
      details: { attempts: SIGN_IN_LOCKOUT.max },
      lockout: { attempts: SIGN_IN_LOCKOUT.max, minutes: SIGN_IN_LOCKOUT.windowMs / 60_000 },
    });
  } catch (e) {
    // A value-free code only: a mail provider's error text can carry the address (ACA-1042).
    warn("sign-in lockout email failed", { code: failureCode(e) });
  }
}

/**
 * One wrong password for an account (ACA-2772: `sign_in.password_failed`): the security event and
 * the audit lines, no email (the lockout's tells the person), and a row of the person's sign-in
 * history (ACA-2771; the try that paused password sign-in reads "locked"). Keyed by the window and the try's
 * number, so each wrong try is one line and a retried hook adds none. Nothing for an address without
 * an account. Never throws.
 */
export async function noteWrongPassword(
  email: string,
  attempt: number,
  now = Date.now(),
): Promise<void> {
  try {
    const user = await db.queryRow<{ id: string; email: string }>`
      SELECT id, email FROM "user" WHERE email = ${normalizeEmail(email)}`;
    if (!user) return;
    const window = rateLimitKey(SIGN_IN_LOCKOUT, user.email, now).window;
    const told = await recordAccountChange({
      event: "sign_in.password_failed",
      userUuid: user.id,
      // The cache down counts nothing (0): each such try is its own line.
      dedupe: attempt > 0 ? `${window}:${attempt}` : `${window}:uncounted:${now}`,
      actor: SIGN_IN_SYSTEM,
      device: null,
      details: { attempt },
    });
    // ACA-2771: the try in the person's own sign-in history (device label, country, outcome), once
    // (a retried hook finds the try told already and adds no second row).
    if (told !== "already_told")
      await recordRefusedSignIn(user.id, wrongPasswordOutcome(attempt, SIGN_IN_LOCKOUT.max));
  } catch (e) {
    warn("wrong password not recorded", { code: failureCode(e) });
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
  onWrong: (email: string, attempt: number) => Promise<void> = noteWrongPassword,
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
            const attempt = await recordFailedSignIn(counter, email);
            // ACA-2772: the wrong try's event and audit lines, for an account only. Never waited for
            // (a floor of 0): the answer must not take longer for an address with an account.
            await raceToFloor(onWrong(email, attempt), started, 0);
            if (attempt === SIGN_IN_LOCKOUT.max)
              // The warning email goes to an account only; the fifth wrong try answers at the same floor for a known
              // and an unknown address (equal-timing.ts, ACA-1042), whatever the lookup and the send took.
              await raceToFloor(onLocked(email), started);
          }),
        },
      ],
    },
  };
}
