import { asSecondFactor } from "./second-factor";

/*
 * The factor-bound rule for every member (ACA-2437), the pure part. member-factor-guard.ts reads
 * the session and the account and asks `memberFactorDecision`.
 *
 * Better Auth's passkey routes ask only for a fresh session the caller owns, and two-factor runs
 * with `allowPasswordless`, so a session that proved no second factor (an emailed sign-in link, a
 * password sign-in on a trusted device, a password set through a reset email) could add a passkey
 * of its own, remove the member's passkeys, or read, re-key or turn off the authenticator. A
 * passkey added that way then signs in as "passkey" and passes step-up, so an inbox alone would
 * be enough to take over every check that asks for a second factor.
 *
 * The rule: when the account already HAS a second factor (a passkey, or two-step verification
 * turned on), the routes below need a session that proved one (`session.secondFactor`: totp /
 * backup_code / passkey). An account with no factor yet may still enrol its first one: that is
 * how every member starts. An Impersonation Session never counts as having proved a factor (an
 * operator never proves the member's). A stored factor is read strictly: an unknown value is none.
 */

/** Better Auth routes that add, remove, reveal or replace a second factor of the signed-in account. */
export const MEMBER_FACTOR_BOUND_PATHS: readonly string[] = [
  "/passkey/generate-register-options",
  "/passkey/verify-registration",
  "/passkey/delete-passkey",
  "/two-factor/enable",
  "/two-factor/disable",
  "/two-factor/generate-backup-codes",
  "/two-factor/get-totp-uri",
  // Server-only in Better Auth 1.7 (no route); listed so a release that exposes it is covered.
  "/two-factor/view-backup-codes",
];

/** The refusal's machine code (Better Auth APIError FORBIDDEN, body `code`). Clients key on it. */
export const SECOND_FACTOR_REQUIRED = "SECOND_FACTOR_REQUIRED";

export type MemberFactorDecision = "allow" | "factor_required";

/** Whether a Better Auth route path (no query string) is one this rule guards. */
export function isMemberFactorBoundPath(path: string | null | undefined): boolean {
  return !!path && MEMBER_FACTOR_BOUND_PATHS.includes(path);
}

/**
 * May this session use a factor-bound route? An account with no factor: yes (its first
 * enrolment). An account with one: only a session that proved a factor, never an Impersonation
 * Session.
 */
export function memberFactorDecision(a: {
  hasFactor: boolean;
  sessionFactor: unknown;
  impersonated: boolean;
}): MemberFactorDecision {
  if (!a.hasFactor) return "allow";
  return !a.impersonated && asSecondFactor(a.sessionFactor) ? "allow" : "factor_required";
}
