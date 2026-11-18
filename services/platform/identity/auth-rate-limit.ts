import type { IncomingHttpHeaders, ServerResponse } from "node:http";

import { normalizeEmail } from "@academorix/identity";
import type { BetterAuthPlugin, BetterAuthRateLimitOptions } from "better-auth";
import { warn } from "encore.dev/log";
import type { IntKeyspace } from "encore.dev/storage/cache";

import {
  clientIpFrom,
  consume,
  RATE_LIMITED,
  RATE_LIMITED_DETAILS,
  rateLimitKey,
  secondsLeft,
  type RateLimitKey,
  type RateLimitRule,
} from "../../lib/rate-limit";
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

/**
 * Per-address limits on Better Auth's email routes, on top of its per-network limiter: a
 * credential-stuffing run spread over many networks still stops at one address's allowance.
 * Counted for every address alike, known or not, so a refusal says nothing about an account.
 */
export const AUTH_EMAIL_LIMITS: Record<string, RateLimitRule> = {
  "/sign-in/email": { bucket: "auth-signin-email", max: 10, windowMs: FIFTEEN_MIN },
  "/sign-in/magic-link": { bucket: "auth-magic-email", max: 5, windowMs: FIFTEEN_MIN },
  // The typed code from the same mail (sign-in-code.ts): every try counts, right or wrong, so one
  // address gets at most 10 in 15 minutes whatever networks they come from (a code also dies after
  // 5 wrong tries). It is the magic link's request that sends the mail, so that route's rule above
  // already limits how many codes can be asked for.
  "/sign-in/email-otp": { bucket: "auth-code-email", max: 10, windowMs: FIFTEEN_MIN },
  "/sign-up/email": { bucket: "auth-signup-email", max: 5, windowMs: FIFTEEN_MIN },
  "/request-password-reset": { bucket: "auth-reset-email", max: 5, windowMs: FIFTEEN_MIN },
  "/forget-password": { bucket: "auth-reset-email", max: 5, windowMs: FIFTEEN_MIN },
  "/send-verification-email": { bucket: "auth-verify-email", max: 5, windowMs: FIFTEEN_MIN },
  // Twilio Verify rate-limits too; this stops us paying for a flood of sends to one number.
  // Password sign-in by number: the per-address cap on /sign-in/email must not be bypassable.
  "/sign-in/phone-number": { bucket: "auth-signin-phone", max: 10, windowMs: FIFTEEN_MIN },
  "/phone-number/send-otp": { bucket: "auth-phone-send", max: 5, windowMs: FIFTEEN_MIN },
  "/phone-number/verify": { bucket: "auth-phone-verify", max: 10, windowMs: FIFTEEN_MIN },
};

/** The rule for a Better Auth request path (`/auth/sign-in/email` → sign-in), if any. */
export function emailRuleFor(pathname: string): RateLimitRule | null {
  const route = Object.keys(AUTH_EMAIL_LIMITS).find((r) => pathname.endsWith(r));
  return route ? AUTH_EMAIL_LIMITS[route]! : null;
}

/**
 * The one body field a route's per-address limit counts (the lead's CR1, 18 Nov). Phone routes
 * count the phone number only; every other route counts the normalised email only. A field the
 * route does not use never picks the bucket: before this, the key was `phone || email` on every
 * route, so a random `phoneNumber` sent with each code guess gave each guess a fresh bucket.
 */
export function limitFieldFor(pathname: string): "email" | "phone" {
  return /\/(?:sign-in\/phone-number|phone-number\/)/.test(pathname) ? "phone" : "email";
}

/**
 * The lead's CR2 (18 Nov): a rolling 24-hour cap per address on tries of the typed sign-in code,
 * on top of the 10 per 15 minutes above (which alone allows about 960 a day). Every try counts,
 * right or wrong: a right one ends the sign-in, so in practice the count is of wrong ones.
 */
export const CODE_TRIES_PER_DAY: RateLimitRule = {
  bucket: "auth-code-email-day",
  max: 30,
  windowMs: 24 * 60 * 60_000,
};

/**
 * Count one hit on `value` and decide over a ROLLING window: the current fixed window's count
 * plus the previous window's, weighted by the share of it that still falls inside the last
 * `windowMs` (the usual two-window estimate). When the cache errors it logs a warning, like
 * `consume`, and lets the try through unless `failClosed` (the typed code's caps use it).
 */
export async function consumeRolling(
  counter: IntKeyspace<RateLimitKey>,
  rule: RateLimitRule,
  value: string,
  now = Date.now(),
  failClosed = false,
): Promise<{ allowed: boolean; retryAfter: number }> {
  let current: number;
  try {
    current = await counter.increment(rateLimitKey(rule, value, now), 1);
  } catch (err) {
    warn(`rate limit: cache unavailable, request ${failClosed ? "refused" : "let through"}`, {
      bucket: rule.bucket,
      error: err instanceof Error ? err.message : String(err),
    });
    return failClosed
      ? { allowed: false, retryAfter: secondsLeft(rule, now) }
      : { allowed: true, retryAfter: 0 };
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

/** 429 + Retry-After with the backend's stable error body. */
export const tooManyResponse = (retryAfter: number) =>
  new Response(
    JSON.stringify({
      code: "resource_exhausted",
      message: RATE_LIMITED,
      details: RATE_LIMITED_DETAILS,
    }),
    {
      status: 429,
      headers: { "content-type": "application/json", "retry-after": String(retryAfter) },
    },
  );

/** Better Auth plugin: the per-address limits above (POST bodies carrying an `email` or a `phoneNumber`). */
export function emailRateLimitPlugin(
  counter: IntKeyspace<RateLimitKey>,
  enabled: boolean,
  /**
   * The daily code cap's store: kept two days (cache.ts codeTriesDaily). Required, with no default,
   * so no caller can fall back to the 2-hour `counter` (lead verdicts Z8, N9).
   */
  dayCounter: IntKeyspace<RateLimitKey>,
): BetterAuthPlugin {
  // N9: refused at start-up, not by wiring alone: no day store, or the 2-hour store given as the
  // day store, would let the daily cap forget its count after two hours.
  if (!dayCounter || dayCounter === counter)
    throw new Error("emailRateLimitPlugin needs its own day store (cache.ts codeTriesDaily)");
  return {
    id: "academorix-email-rate-limit",
    async onRequest(request) {
      if (!enabled || request.method !== "POST") return;
      const rule = emailRuleFor(new URL(request.url).pathname);
      if (!rule) return;
      let body: { email?: unknown; phoneNumber?: unknown };
      try {
        body = (await request.clone().json()) as typeof body;
      } catch {
        return; // not JSON: Better Auth answers it
      }
      // CR1: the route's own field only, never a field the caller adds to pick a bucket.
      const key =
        limitFieldFor(new URL(request.url).pathname) === "phone"
          ? typeof body.phoneNumber === "string"
            ? body.phoneNumber.trim()
            : ""
          : typeof body.email === "string"
            ? normalizeEmail(body.email)
            : "";
      if (!key) return;
      // The typed code is guarded by counters alone, so while the cache is down its caps refuse
      // instead of letting guesses through (the link in the same mail still works).
      const isCode = new URL(request.url).pathname.endsWith(CODE_SIGN_IN_PATH);
      const d = await consume(counter, rule, key, Date.now(), isCode);
      if (!d.allowed) return { response: tooManyResponse(d.retryAfter) };
      // CR2: the typed code also has a rolling 24-hour cap per address.
      if (isCode) {
        const day = await consumeRolling(dayCounter, CODE_TRIES_PER_DAY, key, Date.now(), true);
        if (!day.allowed) return { response: tooManyResponse(day.retryAfter) };
      }
    },
  };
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
