import { hasFresh, type FreshKind } from "../../../../../../platform/service-kit/step-up-rule";
import { asSecondFactor } from "../functions/second-factor.function";

/*
 * The factor-bound rule for every member (ACA-2437, made fresh by ACA-2769), the pure part.
 * member-factor-guard.ts reads the session and the account and asks `memberFactorRouteDecision`.
 *
 * Better Auth's passkey routes ask only for a fresh session the caller owns, and two-factor runs
 * with `allowPasswordless`, so a session that proved no second factor (an emailed sign-in link, a
 * password sign-in on a trusted device, a password set through a reset email) could remove the
 * member's passkeys, or read, re-key or turn off the authenticator, or move the account to another
 * address. A passkey added that way then signs in as "passkey" and passes step-up, so an inbox
 * alone would be enough to take over every check that asks for a second factor.
 *
 * The rule ("Confirm it's you" before a factor or the address changes; ACA-2769 requireFresh):
 *   - removing, reading or re-keying a factor, when the account HAS one: a session that proved a
 *     STRONG factor (authenticator code, backup code, passkey) in the fresh window (10 minutes,
 *     lib/step-up-rule.ts). An account with none has nothing to remove.
 *   - finishing an authenticator enrolment from a session (`/two-factor/verify-totp` with a session
 *     and two-step still off): when the account already has a passkey, the same fresh strong proof;
 *     when it has no factor (its first enrolment, ACA-2769 D1), a fresh STANDARD proof (the code
 *     emailed to the member's own address counts) or, for an operator, the roster's invite window
 *     (`invited`); either way, or the next sign-in after an approved operator recovery (as starting
 *     one asks, backup-codes-plugin.ts). So an enrolment planted earlier cannot be finished later
 *     from a session that proved nothing, and a stolen session alone never turns on a first factor.
 *   - changing the sign-in address: with a factor, the fresh strong proof; without one, any fresh
 *     proof including the code emailed to the CURRENT address (a member's `standard` act).
 *   - starting an enrolment (`/two-factor/enable`, the passkey registration routes) and making new
 *     backup codes are ruled by backup-codes-plugin.ts (fresh strong proof; for a first factor a
 *     fresh standard proof or an operator's invite; or the recovery sign-in): not listed here, so
 *     the recovery path is never refused twice.
 *
 * An Impersonation Session never counts as having proved a factor (an operator never proves the
 * member's). A stored factor is read strictly: an unknown value is none.
 */

/** Better Auth routes that remove, reveal or replace a second factor of the signed-in account. */
export const MEMBER_FACTOR_BOUND_PATHS: readonly string[] = [
  "/passkey/delete-passkey",
  "/two-factor/disable",
  "/two-factor/get-totp-uri",
  // Server-only in Better Auth 1.7 (no route); listed so a release that exposes it is covered.
  "/two-factor/view-backup-codes",
];

/** Routes that FINISH an authenticator enrolment when called with a session (see the header). */
export const MEMBER_ENROLMENT_FINISH_PATHS: readonly string[] = [
  "/two-factor/verify-totp",
  "/two-factor/verify-otp",
];

/** Routes that move the account to another sign-in address. */
export const MEMBER_EMAIL_CHANGE_PATHS: readonly string[] = [
  "/change-email",
  "/email-otp/change-email",
];

/** The refusal's machine code (Better Auth APIError FORBIDDEN, body `code`). Clients key on it. */
export const SECOND_FACTOR_REQUIRED = "SECOND_FACTOR_REQUIRED";

export type MemberFactorDecision = "allow" | "factor_required";

/** What the session row says about its proof. */
export interface SessionProof {
  sessionFactor: unknown;
  sessionFactorAt: unknown;
  impersonated: boolean;
}

/** Whether a Better Auth route path (no query string) removes, reveals or replaces a factor. */
export function isMemberFactorBoundPath(path: string | null | undefined): boolean {
  return !!path && MEMBER_FACTOR_BOUND_PATHS.includes(path);
}

/** Whether a Better Auth route path finishes an authenticator enrolment when called with a session. */
export function isMemberEnrolmentFinishPath(path: string | null | undefined): boolean {
  return !!path && MEMBER_ENROLMENT_FINISH_PATHS.includes(path);
}

/** Whether a Better Auth route path changes the sign-in address. */
export function isMemberEmailChangePath(path: string | null | undefined): boolean {
  return !!path && MEMBER_EMAIL_CHANGE_PATHS.includes(path);
}

/** Every route the guard looks at (it then judges each with `memberFactorRouteDecision`). */
export function isMemberFactorGuardedPath(path: string | null | undefined): boolean {
  return (
    isMemberFactorBoundPath(path) ||
    isMemberEnrolmentFinishPath(path) ||
    isMemberEmailChangePath(path)
  );
}

const isoOf = (v: unknown): string | null => {
  if (!(v instanceof Date) && typeof v !== "string") return null;
  const at = new Date(v).getTime();
  return Number.isFinite(at) ? new Date(at).toISOString() : null;
};

/**
 * Whether the session proved a factor that counts for `kind` in the fresh window. Strict: a proof
 * with no known label never counts here (lib/step-up-rule.ts keeps a label-less legacy stamp for a
 * member's standard acts; changing factors or the address does not).
 */
export function sessionProved(p: SessionProof, kind: FreshKind, now: number): boolean {
  const label = asSecondFactor(p.sessionFactor);
  if (p.impersonated || !label) return false;
  return hasFresh(
    {
      secondFactor: label,
      secondFactorAt: isoOf(p.sessionFactorAt),
      actingFor: null,
    },
    kind,
    { now },
  );
}

/**
 * May this session (of a request that has one) use the route at `path`? The account's factors are
 * read now: its passkey count and whether two-step verification is on. `recovery`: an approved
 * operator recovery is usable by this session (operator-recovery-store.ts `usableRecoveryFor`).
 * `invited`: the account is an operator's inside its roster invite window (`inviteWindowOpen`).
 */
export function memberFactorRouteDecision(
  a: SessionProof & {
    path: string | null | undefined;
    passkeys: number;
    totpEnabled: boolean;
    recovery: boolean;
    invited?: boolean;
    now: number;
  },
): MemberFactorDecision {
  const hasFactor = a.passkeys > 0 || a.totpEnabled;
  const strong = () => sessionProved(a, "strong", a.now);
  if (isMemberFactorBoundPath(a.path)) return !hasFactor || strong() ? "allow" : "factor_required";
  if (isMemberEnrolmentFinishPath(a.path)) {
    // Two-step already on: the code only checks a factor the account has; nothing is added.
    if (a.totpEnabled || a.recovery) return "allow";
    if (a.passkeys > 0) return strong() ? "allow" : "factor_required";
    // The account's first factor (ACA-2769 D1): a fresh standard proof, or an operator's invite.
    if (a.invited === true && !a.impersonated) return "allow";
    return sessionProved(a, "standard", a.now) ? "allow" : "factor_required";
  }
  if (isMemberEmailChangePath(a.path)) {
    if (hasFactor) return strong() ? "allow" : "factor_required";
    return sessionProved(a, "standard", a.now) ? "allow" : "factor_required";
  }
  return "allow";
}

/**
 * Pure: an operator's roster entry is "invited, not yet enrolled" and its window is still open at
 * `now` (set by an operator with `roster` when they invite or reset; operator-sign-in.ts
 * `enrolmentDecision` reads the same two values). Not an operator, or no readable window: no.
 */
export function inviteWindowOpen(
  roster: { operator: boolean; enrolUntil: string | null },
  now: number,
): boolean {
  if (!roster.operator || !roster.enrolUntil) return false;
  const until = Date.parse(roster.enrolUntil);
  return Number.isFinite(until) && until > now;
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
