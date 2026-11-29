import type { SignInMethod } from "@academorix/domain";

/*
 * How a session was made, from the Better Auth endpoint that created it (sign-in by realm, step e).
 * A second-factor step creates the session after a password, so it counts as `password`. Paths
 * not listed (phone codes, dev sign-in, a session re-issued by a settings change) answer null:
 * a realm that requires a method refuses such a session on its hosts.
 */
const EXACT: Readonly<Record<string, SignInMethod>> = {
  "/sign-in/email": "password",
  "/two-factor/verify-totp": "password",
  "/two-factor/verify-backup-code": "password",
  "/magic-link/verify": "email_link",
  "/email-otp/verify-email": "email_code",
  "/sign-in/email-otp": "email_code",
  "/passkey/verify-authentication": "passkey",
  "/callback/google": "google",
  "/callback/apple": "apple",
  "/oauth2/callback/uae-pass": "uae_pass",
  "/sso/redeem": "sso",
};

export function signInMethodForPath(path: string | null | undefined): SignInMethod | null {
  return path && Object.hasOwn(EXACT, path) ? EXACT[path]! : null;
}
