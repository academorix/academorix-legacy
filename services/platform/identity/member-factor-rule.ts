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

/**
 * Routes that FINISH an authenticator enrolment when called with a session: a right code turns
 * two-step verification on (and /two-factor/verify-totp makes a new session that second-factor.ts
 * stamps "totp"). Without a session they are the second step of a sign-in, and the guard leaves
 * them alone. With one, they would let a planted enrolment through: while an account has no
 * factor, `/two-factor/enable` is open (its first enrolment), so someone with the inbox alone could
 * start one and keep the secret unconfirmed; after the member adds a passkey, a new emailed-link
 * session could confirm it and come out with a session that passes every check. So, with a
 * session and two-step not yet on, confirming needs what adding a factor needs: a proved factor
 * when the account already has a passkey.
 */
export const MEMBER_ENROLMENT_FINISH_PATHS: readonly string[] = [
  "/two-factor/verify-totp",
  "/two-factor/verify-otp",
];

/** Whether a Better Auth route path finishes an authenticator enrolment when called with a session. */
export function isMemberEnrolmentFinishPath(path: string | null | undefined): boolean {
  return !!path && MEMBER_ENROLMENT_FINISH_PATHS.includes(path);
}

/** Every route the guard looks at (it then judges each with `memberFactorRouteDecision`). */
export function isMemberFactorGuardedPath(path: string | null | undefined): boolean {
  return isMemberFactorBoundPath(path) || isMemberEnrolmentFinishPath(path);
}

/**
 * May this session (of a request that has one) use the route at `path`? The account's factors are
 * read now: its passkey count and whether two-step verification is on.
 *
 * - a factor-bound route: `memberFactorDecision` with "has a factor" = a passkey or two-step on;
 * - an enrolment-finishing route: when two-step is already on, the code only checks a factor the
 *   account has, so it is allowed; otherwise it adds one, judged like adding a factor to an account
 *   whose only factors are its passkeys;
 * - any other route: allowed (the guard does not look at it).
 */
export function memberFactorRouteDecision(a: {
  path: string | null | undefined;
  passkeys: number;
  totpEnabled: boolean;
  sessionFactor: unknown;
  impersonated: boolean;
}): MemberFactorDecision {
  const session = { sessionFactor: a.sessionFactor, impersonated: a.impersonated };
  if (isMemberEnrolmentFinishPath(a.path)) {
    if (a.totpEnabled) return "allow";
    return memberFactorDecision({ hasFactor: a.passkeys > 0, ...session });
  }
  if (!isMemberFactorBoundPath(a.path)) return "allow";
  return memberFactorDecision({ hasFactor: a.passkeys > 0 || a.totpEnabled, ...session });
}

/**
 * A request may name two sessions: a cookie and a `Bearer` header. Better Auth's bearer plugin
 * turns the header into the session cookie before the endpoint runs, and some endpoints read the
 * session again from those headers, so the one the endpoint acts on is not always the one a
 * before-hook verified. The request passes only when EVERY session it names passes.
 */
export function memberFactorRequestDecision(
  decisions: readonly MemberFactorDecision[],
): MemberFactorDecision {
  return decisions.every((d) => d === "allow") ? "allow" : "factor_required";
}
