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
  rateLimitNow,
  secondsLeft,
  type RateLimitRule,
} from "../../../../../../lib/rate-limit";
import { isE164 } from "./phone-verify";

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
        rateLimitNow(),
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
};

export const AUTH_EMAIL_LIMITS: Record<string, AddressRule> = {
  "/sign-in/email": { bucket: "auth-signin-email", max: 10, windowMs: FIFTEEN_MIN },
  "/sign-in/magic-link": { bucket: "auth-magic-email", max: 5, windowMs: FIFTEEN_MIN },
  // The typed code from the same mail (`/sign-in/email-otp`) has NO per-address rule, on purpose (CN-7, the lead's
  // ruling of 19 Nov): a stranger who posts junk codes for an address must never lock that address out of its code.
  // Its tries are counted per browser-bound code instead (sign-in-code.ts `CODE_TRIES_PER_BROWSER`), and only after
  // the F46 check, so a try without the asking browser's cookie costs nobody anything.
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

/** The backend's stable 429 body (answered with `Retry-After`). */
export const tooManyBody = () => ({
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
            const d = await consume(counter, rule, key, rateLimitNow());
            if (!d.allowed)
              throw new APIError("TOO_MANY_REQUESTS", tooManyBody(), {
                "retry-after": String(d.retryAfter),
              });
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
 * Which per-user cap refused a send (the log line carries this and the user id, never the number). `unavailable` is
 * the cache failing on any of the counts (hourly, pair or daily), which refuses (fails closed) for this cap only. It is
 * never tagged `codes` or `numbers`, so the alert tells an outage from abuse (ACA-2225).
 */
export type PhoneSendCap = "codes" | "numbers" | "unavailable";

/**
 * Every cap a `PHONE_CODE_CAP_REACHED` line can carry: the per-user ones above, and `global`, the platform-wide hourly
 * ceiling on paid sends (`capPhoneSendGlobal`, ACA-2225).
 */
export type PhoneSendCapTag = PhoneSendCap | "global";

/** The log message a per-user send-otp refusal writes (warn level): the alert matches on it. */
export const PHONE_CODE_CAP_REACHED = "phone code cap reached";

/**
 * Added to a (user, number, day) pair's `seen` counter once the pair is admitted under the daily cap. Every request
 * adds 1 to the pair first, so a value above this means "admitted"; at or below it, "being decided" or "refused".
 * A pair is incremented at most `codes.max` times an hour (the hourly cap runs first), so ordinary increments never
 * reach it.
 */
export const PHONE_PAIR_ADMITTED = 1_000_000;

/**
 * Added to a pair's `seen` counter when its decision is a refusal (the day's distinct numbers are full), so a later
 * request tells "refused for the rest of the day" (answered with the seconds to midnight) from "being decided by a
 * parallel request" (answered with `PHONE_PAIR_DECIDING_RETRY`), ACA-2225. Far above the ordinary increments, far
 * below `PHONE_PAIR_ADMITTED`.
 */
export const PHONE_PAIR_REFUSED = 10_000;

/**
 * The `Retry-After` (seconds) of a send refused because a parallel request is still deciding the same number (a
 * double tap). That decision is a few cache round trips away, not midnight (ACA-2225).
 */
export const PHONE_PAIR_DECIDING_RETRY = 5;

type PhoneSendDecision =
  | { allowed: true }
  | { allowed: false; cap: PhoneSendCap; retryAfter: number };

/**
 * Count one send-otp for `userId` to `number` and decide (pure over the counter, so a test can drive it).
 *
 * Fails CLOSED: a cache error refuses the send (ACA-2221, CTO), tagged `unavailable` (ACA-2225). With the cache down
 * the per-number cap and the per-network limiter fail open, so without this one a signed-in account could make
 * unlimited paid sends.
 *
 * Atomic with the cache's own increments only (INCRBY; Encore's cache has no scripts):
 *   1. the hourly count, an increment of its own (fixed window), so a cache error is told apart from a full hour. A
 *      request it refuses never touches the pair;
 *   2. `n = increment(pair, 1)`: exactly one request per pair and day sees `n = 1` and decides it.
 *      `n > PHONE_PAIR_ADMITTED` = admitted earlier today (a resend, not counted again); `n > PHONE_PAIR_REFUSED` =
 *      refused earlier today (wait until midnight); anything else = a parallel request is deciding it right now
 *      (refused, wait `PHONE_PAIR_DECIDING_RETRY` seconds);
 *   3. the deciding request takes a slot on the daily distinct count (its own increment, ACA-2231); admitted, it adds
 *      `PHONE_PAIR_ADMITTED` to the pair; refused (the day is full), it adds `PHONE_PAIR_REFUSED`. A cache error before
 *      the decision is final is not a refusal of the number: the decider undoes it (`undecidePhonePair`), so the next
 *      request decides afresh (ACA-2231).
 * A cache error on step 2 itself may hide an increment that landed (its reply lost): the pair would then read "being
 * decided" all day with nobody deciding it. So that request clears the pair too, and the next request decides afresh
 * (ACA-2225). Clearing only ever re-decides a number, which takes another daily slot: stricter, never looser.
 * So parallel sends to a new number at the cap cannot pass: the one that decides is refused, and the others see
 * an undecided pair and are refused too. A double tap on a number not yet admitted gets one send and one 429.
 *
 * `Retry-After` of a refusal: the end of the clock hour (`codes`, or a cache error once the pair is cleared), midnight
 * UTC (`numbers` refused for the day, or a cache error that left the pair behind), or `PHONE_PAIR_DECIDING_RETRY`.
 */
export async function consumePhoneSend(
  counter: IntKeyspace<RateLimitKey>,
  userId: string,
  number: string,
  limits: PhoneSendUserLimits = PHONE_SEND_USER_LIMITS,
  now = Date.now(),
): Promise<PhoneSendDecision> {
  const unavailable = (bucket: string, err: unknown, pairCleared: boolean): PhoneSendDecision => {
    warn("rate limit: cache unavailable, request refused", {
      bucket,
      error: err instanceof Error ? err.message : String(err),
    });
    return {
      allowed: false,
      cap: "unavailable",
      // A pair left behind refuses the number until midnight; otherwise the next try decides afresh.
      retryAfter: secondsLeft(pairCleared ? limits.codes : limits.numbers, now),
    };
  };
  try {
    const codes = await counter.increment(rateLimitKey(limits.codes, userId, now), 1);
    if (codes > limits.codes.max)
      return { allowed: false, cap: "codes", retryAfter: secondsLeft(limits.codes, now) };
  } catch (err) {
    return unavailable(limits.codes.bucket, err, true);
  }
  const refusedToday: PhoneSendDecision = {
    allowed: false,
    cap: "numbers",
    retryAfter: secondsLeft(limits.numbers, now),
  };
  const pairKey = rateLimitKey(limits.seen, `${userId}|${number}`, now);
  const numbersKey = rateLimitKey(limits.numbers, userId, now);
  let n: number;
  try {
    n = await counter.increment(pairKey, 1);
  } catch (err) {
    return unavailable(limits.seen.bucket, err, await undecidePhonePair(counter, pairKey, null));
  }
  if (n > PHONE_PAIR_ADMITTED) return { allowed: true };
  if (n > PHONE_PAIR_REFUSED) return refusedToday;
  if (n > 1) return { allowed: false, cap: "numbers", retryAfter: PHONE_PAIR_DECIDING_RETRY };
  let bucket = limits.numbers.bucket;
  let slotTaken = false;
  try {
    const count = await counter.increment(numbersKey, 1);
    bucket = limits.seen.bucket;
    if (count > limits.numbers.max) {
      await counter.increment(pairKey, PHONE_PAIR_REFUSED);
      return refusedToday;
    }
    slotTaken = true;
    await counter.increment(pairKey, PHONE_PAIR_ADMITTED);
    return { allowed: true };
  } catch (err) {
    return unavailable(
      bucket,
      err,
      await undecidePhonePair(counter, pairKey, slotTaken ? numbersKey : null),
    );
  }
}

/**
 * Undo a decision the cache cut short (ACA-2231). The request that saw `n = 1` owns the pair's decision; if the cache
 * errors before that decision is final, the pair would otherwise read "being decided" for the rest of the day and
 * refuse that number for the user until midnight. So the decider gives back the daily slot it took (if any) and
 * deletes the pair, and the next request decides afresh. Slot first, so a fresh decision never finds it still taken.
 * Also used, with no slot, when the pair's own increment errors (its reply may be lost, ACA-2225).
 * Best effort: if the cache is still failing, a slot left taken is only stricter, and a pair left behind keeps the
 * number refused for the day, as before (that needs the cache to fail twice in a row). Answers whether the pair is
 * gone, so the refusal's `Retry-After` can say which.
 *
 * Safe against parallel requests: a delete only ever makes a number be decided again, and every decision takes its
 * own daily slot, so parallel requests interleaving with it can only take more slots, never admit more numbers. When the admission write
 * reported an error but landed, the delete takes the admission away with the slot, so the next request re-counts it:
 * never looser.
 */
async function undecidePhonePair(
  counter: IntKeyspace<RateLimitKey>,
  pairKey: RateLimitKey,
  numbersKey: RateLimitKey | null,
): Promise<boolean> {
  if (numbersKey) {
    try {
      await counter.increment(numbersKey, -1);
    } catch {
      // Left taken: the daily cap is then a little stricter, never looser.
    }
  }
  try {
    await counter.delete(pairKey);
    return true;
  } catch {
    // Left behind: the number stays refused for this user today (the cache failed again).
    return false;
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
  const d = await consumePhoneSend(counter, opts.userId, opts.number, limits, rateLimitNow());
  if (d.allowed) return;
  warn(PHONE_CODE_CAP_REACHED, { cap: d.cap, userId: opts.userId });
  throw new APIError("TOO_MANY_REQUESTS", tooManyBody(), {
    "retry-after": String(d.retryAfter),
  });
}

/**
 * A platform-wide ceiling on paid phone code sends (ACA-2225): the per-user caps above stop one account, but nothing
 * else stops many accounts (open sign-up) or many known numbers from adding up to a large Twilio bill. Counted for
 * every send-otp that reaches the paid send, signed in or not, after the per-user cap (a request that cap refuses
 * never spends the platform's budget), as one fixed clock-hour window over a single key.
 *
 * Generous on purpose: at launch scale the busiest hour is far below it, so only a run of abuse reaches it, and then
 * the alert on `PHONE_CODE_CAP_REACHED` with the cap `global` fires. Email sign-in (magic link, password) is untouched
 * by it, so nobody is locked out of their account while it holds.
 *
 * Fails OPEN on a cache error (logged by `consume`): a signed-in caller is already refused by the per-user cap, which
 * fails closed, and refusing every phone code platform-wide during a cache blip would be the larger harm.
 */
export const PHONE_SEND_GLOBAL_LIMIT: RateLimitRule = {
  bucket: "auth-phone-send-global",
  max: 500,
  windowMs: HOUR,
};

/** The single key the platform-wide count is kept under (one bucket for everyone). */
const PHONE_SEND_GLOBAL_KEY = "all";

/**
 * The platform-wide send-otp ceiling, applied by the phone plugin's `sendOTP` (better-auth.ts) right before the paid
 * send, for every HTTP caller (`fromHttp`). Throws the backend's standard 429 (`resource_exhausted`, `Retry-After`: the
 * end of the clock hour) when the hour's budget is spent, and writes one `PHONE_CODE_CAP_REACHED` warn line with the
 * cap `global` and the user id when there is a session, never the number.
 */
export async function capPhoneSendGlobal(
  counter: IntKeyspace<RateLimitKey>,
  opts: { enabled: boolean; fromHttp: boolean; userId?: string },
  rule: RateLimitRule = PHONE_SEND_GLOBAL_LIMIT,
): Promise<void> {
  if (!opts.enabled || !opts.fromHttp) return;
  const d = await consume(counter, rule, PHONE_SEND_GLOBAL_KEY, rateLimitNow());
  if (d.allowed) return;
  warn(PHONE_CODE_CAP_REACHED, {
    cap: "global" satisfies PhoneSendCapTag,
    ...(opts.userId ? { userId: opts.userId } : {}),
  });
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
