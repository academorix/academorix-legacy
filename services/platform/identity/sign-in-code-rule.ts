/*
 * The typed sign-in code, as constants and pure rules (no Encore, no storage — unit-tested
 * directly). identity/sign-in-code.ts is the Better Auth side; this file holds what the mailer,
 * the rate limits and the tests share.
 *
 * The code is Better Auth's `emailOTP` sign-in type (`POST /auth/sign-in/email-otp`), reached only
 * from the sign-in LINK request: `POST /auth/sign-in/magic-link` mints the link and, for an
 * existing account, the code, and ONE email carries both (better-auth.ts `sendMagicLink`).
 */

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
 * Which of the two credentials a sign-in at `path` used up, and so which to retire: signing in
 * with the code retires the address's links, signing in with a link retires its code.
 */
export function retiredBySignIn(path: string | null | undefined): "links" | "code" | null {
  if (path === CODE_SIGN_IN_PATH) return "links";
  if (path === MAGIC_LINK_VERIFY_PATH) return "code";
  return null;
}
