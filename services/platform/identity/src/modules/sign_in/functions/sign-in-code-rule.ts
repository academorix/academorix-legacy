/*
 * The typed sign-in code, as constants and pure rules (no Encore, no storage — unit-tested
 * directly). identity/sign-in-code.ts is the Better Auth side; this file holds what the mailer,
 * the rate limits and the tests share.
 *
 * The code is Better Auth's `emailOTP` sign-in type (`POST /auth/sign-in/email-otp`), reached only
 * from the sign-in LINK request: `POST /auth/sign-in/magic-link` mints the link and, for an
 * existing account, the code, and ONE email carries both (better-auth.ts `sendMagicLink`).
 */

import type { RateLimitRule } from "../../../../../../lib/rate-limit";

/** Digits in the code. */
export const SIGN_IN_CODE_LENGTH = 6;

/** How long a code works: ten minutes. (The link keeps its own 15, `magicLink.expiresIn`.) */
export const SIGN_IN_CODE_TTL_SECONDS = 10 * 60;

/**
 * Wrong tries a code survives. Better Auth refuses once `attempts >= allowedAttempts`, so the
 * sixth try — even with the right code — is refused and the code is deleted: five wrong tries
 * kill it and a new one must be requested.
 */
export const SIGN_IN_CODE_TRIES = 5;

/**
 * CN-7 (the lead's ruling, 19 Nov): tries of the typed code are counted per BROWSER-BOUND code, never per address.
 * Keyed on the asking browser's binding (`codeTryKey` below), counted only once the F46 check has passed,
 * every try right or wrong (a right one ends the sign-in, so in practice the count is of wrong ones). Fails CLOSED:
 * six digits are a million values, so no try runs unmetered while the cache is down. A per-address count would let
 * anyone who posts junk codes for an address lock that address out of its own code.
 *
 * Ten in fifteen minutes: the code itself dies after `SIGN_IN_CODE_TRIES` wrong ones, so this only bites a caller
 * hammering a binding after its code is gone. Across codes the bound is the link request's own per-address limit
 * (auth-rate-limit.ts `/sign-in/magic-link`, with Turnstile): each code is one request and five tries at most.
 */
export const CODE_TRIES_PER_BROWSER: RateLimitRule = {
  bucket: "auth-code-browser",
  max: 10,
  windowMs: 15 * 60_000,
};

/** The counter key of a code try: the binding's keyed hash, scoped to the address it was issued for. */
export const codeTryKey = (email: string, browserHash: string): string =>
  `${email.trim().toLowerCase()}|${browserHash}`;

/** Better Auth route paths (relative to `/auth`) the code and the link sign in through. */
export const CODE_SIGN_IN_PATH = "/sign-in/email-otp";
export const MAGIC_LINK_VERIFY_PATH = "/magic-link/verify";

/**
 * The one refusal of `POST /auth/sign-in/email-otp` (body `{ code, message }`, status 400). Better
 * Auth's own `INVALID_OTP`; the plugin's "expired" and "too many attempts" answers are folded into
 * it (sign-in-code.ts), because they exist only for an address that holds a code.
 */
export const INVALID_CODE = { code: "INVALID_OTP", message: "Invalid OTP" } as const;

/** Better Auth's answers that only an address with a stored code can get: to be folded away. */
export const isCodeStateError = (code: unknown): boolean =>
  code === "OTP_EXPIRED" || code === "TOO_MANY_ATTEMPTS";

/** The `verification` row identifier of an address's sign-in code (Better Auth's own shape). */
export const codeIdentifier = (email: string): string =>
  `sign-in-otp-${email.trim().toLowerCase()}`;

/**
 * F46: the cookie (Better Auth's prefix and attributes) that holds the asking browser's random
 * value, and the `verification` row that holds its keyed hash beside the address's code. The
 * prefix is not `sign-in-otp-`, so no address's code row can ever share the identifier.
 */
export const CODE_BROWSER_COOKIE = "sign_in_code_browser";
export const codeBrowserIdentifier = (email: string): string =>
  `sign-in-code-browser:${email.trim().toLowerCase()}`;

/**
 * Every route the `emailOTP` plugin mounts except the sign-in one. Sign-in by code is the only
 * thing the product wants from it: the others would add a second password-reset path, an
 * email-change path and a way to send codes to any address, outside identity's own rules
 * (password policy, per-address limits, the invite-only gate). Better Auth answers these 404
 * (`disabledPaths`); a test pins the list against the installed plugin.
 */
export const DISABLED_CODE_PATHS: readonly string[] = [
  "/email-otp/send-verification-otp",
  "/email-otp/check-verification-otp",
  "/email-otp/verify-email",
  "/email-otp/request-password-reset",
  "/forget-password/email-otp",
  "/email-otp/reset-password",
  "/email-otp/request-email-change",
  "/email-otp/change-email",
];

/**
 * Which credentials a sign-in at `path` retires: signing in with the code retires the address's
 * links. Opening a link retires nothing (the lead's decision, 18 Nov): a link can be opened by
 * something other than the person, a mail scanner for example, and if that deleted the code,
 * people behind a scanning mail gateway could not sign in at all. The code stays good until it is
 * used or runs out, and only in the browser that asked for it (F46, sign-in-code.ts `browser`),
 * so the code read from the mail alone signs in nowhere else.
 */
export function retiredBySignIn(path: string | null | undefined): "links" | null {
  if (path === CODE_SIGN_IN_PATH) return "links";
  return null;
}
