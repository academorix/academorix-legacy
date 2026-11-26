import type { IncomingHttpHeaders, ServerResponse } from "node:http";

import { normalizeEmail } from "@academorix/identity";
import type { BetterAuthPlugin, BetterAuthRateLimitOptions } from "better-auth";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { warn } from "encore.dev/log";
import type { IntKeyspace } from "encore.dev/storage/cache";

import {
  clientIpFrom,
  consume,
  RATE_LIMITED,
  RATE_LIMITED_DETAILS,
  rateLimitKey,
  type RateLimitKey,
  secondsLeft,
  type RateLimitRule,
} from "../../lib/rate-limit";
import { isE164 } from "./phone-verify";
import { CODE_SIGN_IN_PATH } from "./sign-in-code-rule";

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
 *     rule as every other public limit) into a header Better Auth reads instead.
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

const FIFTEEN_MIN = 15 * 60_000;
const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;

/**
 * Per-address limits on Better Auth's email routes, on top of its per-network limiter: a
 * credential-stuffing run spread over many networks still stops at one address's allowance.
 * Counted for every address alike, known or not, so a refusal says nothing about an account.
 */
export type AddressRule = RateLimitRule & {
  /** The body field this route's address comes from; email unless said otherwise. */
  field?: "phoneNumber";
  /** Refuse while the cache is down instead of letting the request through (ACA-2246: the typed code). */
  failClosed?: boolean;
};

export const AUTH_EMAIL_LIMITS: Record<string, AddressRule> = {
  "/sign-in/email": { bucket: "auth-signin-email", max: 10, windowMs: FIFTEEN_MIN },
  "/sign-in/magic-link": { bucket: "auth-magic-email", max: 5, windowMs: FIFTEEN_MIN },
  // The typed code from the same mail (sign-in-code.ts, ACA-2246): every try counts, right or wrong, so one address
  // gets at most 10 in 15 minutes whatever networks they come from (a code also dies after 5 wrong tries). Six digits
  // are a million values, so this one fails CLOSED: with the cache down no try is let through unmetered. The magic
  // link's own rule above limits how many codes can be asked for. The rolling daily cap is `CODE_TRIES_PER_DAY`.
  [CODE_SIGN_IN_PATH]: {
    bucket: "auth-code-email",
    max: 10,
    windowMs: FIFTEEN_MIN,
    failClosed: true,
  },
  "/sign-up/email": { bucket: "auth-signup-email", max: 5, windowMs: FIFTEEN_MIN },
  "/request-password-reset": { bucket: "auth-reset-email", max: 5, windowMs: FIFTEEN_MIN },
  "/forget-password": { bucket: "auth-reset-email", max: 5, windowMs: FIFTEEN_MIN },
  "/send-verification-email": { bucket: "auth-verify-email", max: 5, windowMs: FIFTEEN_MIN },
  // Twilio Verify rate-limits too; this stops us paying for a flood of sends to one number.
  // Password sign-in by number: the per-address cap on /sign-in/email must not be bypassable.
  "/sign-in/phone-number": {
    bucket: "auth-signin-phone",
    max: 10,
    windowMs: FIFTEEN_MIN,
    field: "phoneNumber",
  },
  "/phone-number/send-otp": {
    bucket: "auth-phone-send",
    max: 5,
    windowMs: FIFTEEN_MIN,
    field: "phoneNumber",
  },
  "/phone-number/verify": {
    bucket: "auth-phone-verify",
    max: 10,
    windowMs: FIFTEEN_MIN,
    field: "phoneNumber",
  },
};

/** The rule for a Better Auth route (`/sign-in/email`), or a request path ending in one, if any. */
export function emailRuleFor(pathname: string): AddressRule | null {
  const route = Object.keys(AUTH_EMAIL_LIMITS).find((r) => pathname.endsWith(r));
  return route ? AUTH_EMAIL_LIMITS[route]! : null;
}

/**
 * Better Auth's phone-number password reset. No client calls it (the console, the app and the website reset by email:
 * password-reset.ts), it checks a Twilio code for a caller-named number and then sets a password with no per-number cap
 * and outside the password policy, so it is switched off: `disabledPaths` in better-auth.ts, and refused here too in
 * case a URL form ever reaches the endpoint past that list (ACA-2197).
 */
export const PHONE_PASSWORD_RESET_PATHS = [
  "/phone-number/request-password-reset",
  "/phone-number/reset-password",
] as const;

/** Better Auth's own answer to a number that is not E.164 (`phoneNumberValidator`). */
export const INVALID_PHONE_NUMBER = {
  code: "INVALID_PHONE_NUMBER",
  message: "Invalid phone number",
};

/**
 * The bucket key of a request: taken ONLY from the field the route itself reads (an email route reads
 * `email`, a phone route `phoneNumber`). An extra field of the other kind never changes the bucket:
 * adding a `phoneNumber` to /sign-in/email must not move the caller out of that email's cap (ACA-2197).
 * A phone key is the E.164 value exactly as sent, so one number is one bucket; anything else is refused
 * by `emailRateLimitPlugin` before the route runs (it never opens a bucket of its own).
 * Empty = no key (Better Auth rejects such a body itself and its per-network limiter still counts it).
 */
export function addressKeyFor(rule: AddressRule, body: Record<string, unknown>): string {
  if (rule.field === "phoneNumber")
    return typeof body.phoneNumber === "string" && isE164(body.phoneNumber) ? body.phoneNumber : "";
  return typeof body.email === "string" ? normalizeEmail(body.email) : "";
}

/**
 * A rolling 24-hour cap per address on tries of the typed sign-in code (the lead's CR2, ACA-2246), on top of the 10
 * per 15 minutes above (which alone allows about 960 a day). Every try counts, right or wrong: a right one ends the
 * sign-in, so in practice the count is of wrong ones. Counted in `codeTriesDaily` (cache.ts), kept for two windows.
 */
export const CODE_TRIES_PER_DAY: RateLimitRule = {
  bucket: "auth-code-email-day",
  max: 30,
  windowMs: DAY,
};

/**
 * Count one hit on `value` and decide over a ROLLING window: the current fixed window's count plus the previous
 * window's, weighted by the share of it that still falls inside the last `windowMs` (the usual two-window estimate).
 * Fails CLOSED when the cache errors on the count (the typed code must never run unmetered); a failed read of the
 * previous window counts it as empty.
 */
export async function consumeRolling(
  counter: IntKeyspace<RateLimitKey>,
  rule: RateLimitRule,
  value: string,
  now = Date.now(),
): Promise<{ allowed: boolean; retryAfter: number }> {
  let current: number;
  try {
    current = await counter.increment(rateLimitKey(rule, value, now), 1);
  } catch (err) {
    warn("rate limit: cache unavailable, request refused", {
      bucket: rule.bucket,
      error: err instanceof Error ? err.message : String(err),
    });
    return { allowed: false, retryAfter: secondsLeft(rule, now) };
  }
  let previous = 0;
  try {
    previous = (await counter.get(rateLimitKey(rule, value, now - rule.windowMs))) ?? 0;
  } catch {
    previous = 0; // a miss: nothing counted in the previous window
  }
  const elapsed = (now % rule.windowMs) / rule.windowMs;
  const estimate = previous * (1 - elapsed) + current;
  if (estimate <= rule.max) return { allowed: true, retryAfter: 0 };
  return { allowed: false, retryAfter: secondsLeft(rule, now) };
}

/** The backend's stable 429 body (answered with `Retry-After`). */
const tooManyBody = () => ({
  code: "resource_exhausted",
  message: RATE_LIMITED,
  details: RATE_LIMITED_DETAILS,
});

/**
 * Better Auth plugin: the per-address limits above, and the phone password reset switched off.
 *
 * Counted in a `before` hook from `ctx.body`, the body Better Auth itself parsed and hands the route: whatever the
 * Content-Type (JSON, or the form encoding /sign-in/email and /sign-up/email also accept), the key is read from the
 * very value the route then checks, so no encoding, duplicate field or decoy body can skip or move the count
 * (ACA-2197: the former `onRequest` read the raw body as JSON and let anything else through uncounted). Only HTTP
 * requests are counted (`ctx.request`); our own `auth.api.*` wrappers keep their own limits, as before. It runs
 * after Better Auth's per-network limiter and before the password check, the hash and any send.
 */
export function emailRateLimitPlugin(
  counter: IntKeyspace<RateLimitKey>,
  enabled: boolean,
  /** The typed code's rolling daily cap: kept two days (cache.ts `codeTriesDaily`), never the 2-hour store. */
  dayCounter: IntKeyspace<RateLimitKey> = counter,
): BetterAuthPlugin {
  const disabled = new Set<string>(PHONE_PASSWORD_RESET_PATHS);
  return {
    id: "academorix-email-rate-limit",
    hooks: {
      before: [
        {
          matcher: (ctx) => Boolean(ctx.path && disabled.has(ctx.path)),
          handler: createAuthMiddleware(async () => {
            throw new APIError("NOT_FOUND");
          }),
        },
        {
          matcher: (ctx) => enabled && Boolean(ctx.path && AUTH_EMAIL_LIMITS[ctx.path]),
          handler: createAuthMiddleware(async (ctx) => {
            if (!ctx.request) return;
            const rule = AUTH_EMAIL_LIMITS[ctx.path]!;
            const body = ctx.body;
            if (!body || typeof body !== "object" || Array.isArray(body)) return;
            const fields = body as Record<string, unknown>;
            // A phone route keys only on an E.164 number: refuse anything else here, so `00971…`, a stray space or an
            // invisible character can neither open a bucket of its own nor reach Twilio uncounted (/phone-number/verify
            // has no validator of its own). Better Auth answers the same for sign-in and send-otp.
            if (
              rule.field === "phoneNumber" &&
              typeof fields.phoneNumber === "string" &&
              !isE164(fields.phoneNumber)
            )
              throw new APIError("BAD_REQUEST", INVALID_PHONE_NUMBER);
            const key = addressKeyFor(rule, fields);
            if (!key) return;
            const d = await consume(counter, rule, key, Date.now(), rule.failClosed ?? false);
            if (!d.allowed)
              throw new APIError("TOO_MANY_REQUESTS", tooManyBody(), {
                "retry-after": String(d.retryAfter),
              });
            // The typed code also has a rolling 24-hour cap per address (ACA-2246).
            if (ctx.path === CODE_SIGN_IN_PATH) {
              const day = await consumeRolling(dayCounter, CODE_TRIES_PER_DAY, key);
              if (!day.allowed)
                throw new APIError("TOO_MANY_REQUESTS", tooManyBody(), {
                  "retry-after": String(day.retryAfter),
                });
            }
          }),
        },
      ],
    },
  };
}

/**
 * Per-user caps on `/phone-number/send-otp` for a signed-in caller (ACA-2221). A session may ask for a code to ANY
 * number (that is how a member attaches or changes their own number: send-otp, then verify with `updatePhoneNumber`),
 * and each one is a paid Twilio Verify send, so with open sign-up one account could otherwise make us pay for codes to
 * many numbers. Counted per user id on top of the per-number cap (`AUTH_EMAIL_LIMITS`) and the per-network limiter,
 * which every caller keeps; a caller with no session has nothing to count here (and `sendOTP` sends it nothing for an
 * unknown number).
 *
 *   - `codes`: codes asked for per user per clock hour, whatever the number.
 *   - `numbers`: distinct numbers per user per UTC day. `seen` holds each (user, number) pair's admission for that
 *     day, so asking again for a number already admitted today does not count it twice.
 */
export const PHONE_SEND_USER_LIMITS = {
  codes: { bucket: "auth-phone-send-user", max: 5, windowMs: HOUR },
  numbers: { bucket: "auth-phone-send-user-numbers", max: 10, windowMs: DAY },
  seen: { bucket: "auth-phone-send-user-seen", max: 1, windowMs: DAY },
} satisfies Record<string, RateLimitRule>;

export type PhoneSendUserLimits = typeof PHONE_SEND_USER_LIMITS;

/**
 * Which per-user cap refused a send (the log line carries this and the user id, never the number); `unavailable` is
 * the cache failing, which refuses (fails closed) for this cap only.
 */
export type PhoneSendCap = "codes" | "numbers" | "unavailable";

/** The log message a per-user send-otp refusal writes (warn level): the alert matches on it. */
export const PHONE_CODE_CAP_REACHED = "phone code cap reached";

/**
 * Added to a (user, number, day) pair's `seen` counter once the pair is admitted under the daily cap. Every request
 * adds 1 to the pair first, so a value above this means "admitted"; at or below it, "being decided" or "refused".
 * A pair is incremented at most `codes.max` times an hour (the hourly cap runs first), so ordinary increments never
 * reach it.
 */
export const PHONE_PAIR_ADMITTED = 1_000_000;

type PhoneSendDecision =
  | { allowed: true }
  | { allowed: false; cap: PhoneSendCap; retryAfter: number };

/**
 * Count one send-otp for `userId` to `number` and decide (pure over the counter, so a test can drive it).
 *
 * Fails CLOSED: a cache error refuses the send (ACA-2221, CTO). With the cache down the per-number cap and the
 * per-network limiter fail open, so without this one a signed-in account could make unlimited paid sends.
 *
 * Atomic with the cache's own increments only (INCRBY; Encore's cache has no scripts):
 *   1. the hourly count (`consume`, fail closed). A request it refuses never touches the pair;
 *   2. `n = increment(pair, 1)`: exactly one request per pair and day sees `n = 1` and decides it;
 *      `n > PHONE_PAIR_ADMITTED` = admitted earlier today (a resend, not counted again); anything else = still being
 *      decided by a parallel request, or refused today: refused;
 *   3. the deciding request takes a slot on the daily distinct count (`consume`, fail closed); admitted, it adds
 *      `PHONE_PAIR_ADMITTED` to the pair. Refused, the pair stays refused for the day.
 * So parallel sends to a new number at the cap cannot pass: the one that decides is refused, and the others see
 * an undecided pair and are refused too. A double tap on a number not yet admitted gets one send and one 429.
 */
export async function consumePhoneSend(
  counter: IntKeyspace<RateLimitKey>,
  userId: string,
  number: string,
  limits: PhoneSendUserLimits = PHONE_SEND_USER_LIMITS,
  now = Date.now(),
): Promise<PhoneSendDecision> {
  const codes = await consume(counter, limits.codes, userId, now, true);
  if (!codes.allowed) return { allowed: false, cap: "codes", retryAfter: codes.retryAfter };
  const numbersRefused: PhoneSendDecision = {
    allowed: false,
    cap: "numbers",
    retryAfter: secondsLeft(limits.numbers, now),
  };
  const pairKey = rateLimitKey(limits.seen, `${userId}|${number}`, now);
  try {
    const n = await counter.increment(pairKey, 1);
    if (n > PHONE_PAIR_ADMITTED) return { allowed: true };
    if (n > 1) return numbersRefused;
    const numbers = await consume(counter, limits.numbers, userId, now, true);
    if (!numbers.allowed) return { ...numbersRefused, retryAfter: numbers.retryAfter };
    await counter.increment(pairKey, PHONE_PAIR_ADMITTED);
    return { allowed: true };
  } catch (err) {
    warn("rate limit: cache unavailable, request refused", {
      bucket: limits.seen.bucket,
      error: err instanceof Error ? err.message : String(err),
    });
    return { allowed: false, cap: "unavailable", retryAfter: secondsLeft(limits.codes, now) };
  }
}

/**
 * The per-user send-otp caps, applied by the phone plugin's `sendOTP` (better-auth.ts) for a caller with a session,
 * right before the paid send: throws the backend's standard 429 (`resource_exhausted`, `Retry-After`) when a cap is
 * reached, and writes one `warn` line, `PHONE_CODE_CAP_REACHED`, carrying the cap and the user id, never the number:
 * the line the alert matches. Only HTTP requests are counted (`fromHttp`), like every limit in this file.
 *
 * Why in `sendOTP` and not a `before` hook like the per-number cap: every before hook sees the request's headers as
 * they arrived, and `bearer()` hands its session cookie to the route only after the hooks have run, so a hook would
 * see no session for the app (which signs in with a bearer token) and never count it. `sendOTP` reads the very session
 * the route resolved, and the number the route sends to: E.164 only, since the per-number hook and Better Auth's
 * validator have refused anything else before it.
 */
export async function capPhoneSend(
  counter: IntKeyspace<RateLimitKey>,
  opts: { enabled: boolean; fromHttp: boolean; userId: string; number: string },
  limits: PhoneSendUserLimits = PHONE_SEND_USER_LIMITS,
): Promise<void> {
  if (!opts.enabled || !opts.fromHttp || !isE164(opts.number)) return;
  const d = await consumePhoneSend(counter, opts.userId, opts.number, limits);
  if (d.allowed) return;
  warn(PHONE_CODE_CAP_REACHED, { cap: d.cap, userId: opts.userId });
  throw new APIError("TOO_MANY_REQUESTS", tooManyBody(), {
    "retry-after": String(d.retryAfter),
  });
}

/**
 * Better Auth's own limiter answers 429 with `X-Retry-After`; mirror it as the standard
 * `Retry-After` so every public limit speaks the same header.
 */
export function mirrorRetryAfter(resp: ServerResponse): void {
  const set = resp.setHeader.bind(resp);
  resp.setHeader = ((name: string, value: number | string | readonly string[]) => {
    if (name.toLowerCase() === "x-retry-after") set("Retry-After", value);
    return set(name, value);
  }) as ServerResponse["setHeader"];
}
