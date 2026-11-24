import type { IncomingHttpHeaders, ServerResponse } from "node:http";

import { normalizeEmail } from "@academorix/identity";
import type { BetterAuthPlugin, BetterAuthRateLimitOptions } from "better-auth";
import type { IntKeyspace } from "encore.dev/storage/cache";

import {
  clientIpFrom,
  consume,
  RATE_LIMITED,
  RATE_LIMITED_DETAILS,
  type RateLimitKey,
  type RateLimitRule,
} from "../../lib/rate-limit";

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
export type AddressRule = RateLimitRule & {
  /** The body field this route's address comes from; email unless said otherwise. */
  field?: "phoneNumber";
};

export const AUTH_EMAIL_LIMITS: Record<string, AddressRule> = {
  "/sign-in/email": { bucket: "auth-signin-email", max: 10, windowMs: FIFTEEN_MIN },
  "/sign-in/magic-link": { bucket: "auth-magic-email", max: 5, windowMs: FIFTEEN_MIN },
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

/** The rule for a Better Auth request path (`/auth/sign-in/email` → sign-in), if any. */
export function emailRuleFor(pathname: string): AddressRule | null {
  const route = Object.keys(AUTH_EMAIL_LIMITS).find((r) => pathname.endsWith(r));
  return route ? AUTH_EMAIL_LIMITS[route]! : null;
}

/** A phone number as one bucket key: spaces, dashes, dots and brackets do not open a new bucket. */
export const normalizePhone = (v: string): string => v.replace(/[\s\-.()]/g, "");

/**
 * The bucket key of a request: taken ONLY from the field the route itself reads (an email route reads
 * `email`, a phone route `phoneNumber`). An extra field of the other kind never changes the bucket:
 * adding a `phoneNumber` to /sign-in/email must not move the caller out of that email's cap (ACA-2197).
 * Empty = no key (Better Auth rejects such a body itself and its per-network limiter still counts it).
 */
export function addressKeyFor(rule: AddressRule, body: Record<string, unknown>): string {
  if (rule.field === "phoneNumber")
    return typeof body.phoneNumber === "string" ? normalizePhone(body.phoneNumber.trim()) : "";
  return typeof body.email === "string" ? normalizeEmail(body.email) : "";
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
): BetterAuthPlugin {
  return {
    id: "academorix-email-rate-limit",
    async onRequest(request) {
      if (!enabled || request.method !== "POST") return;
      const rule = emailRuleFor(new URL(request.url).pathname);
      if (!rule) return;
      let body: Record<string, unknown>;
      try {
        const parsed: unknown = await request.clone().json();
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return;
        body = parsed as Record<string, unknown>;
      } catch {
        return; // not JSON: Better Auth answers it
      }
      const key = addressKeyFor(rule, body);
      if (!key) return;
      const d = await consume(counter, rule, key);
      if (!d.allowed) return { response: tooManyResponse(d.retryAfter) };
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
