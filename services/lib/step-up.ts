import type { AuthData } from "./auth-data";
import { coded } from "./errors";

/*
 * Fresh second factor (docs/policies/tenant-erasure.md): a destructive owner action needs a
 * factor proved in the last few minutes, at sign-in or with POST /identity/me/step-up.
 * `AuthData.secondFactorAt` is set only by identity's authHandler from the session row.
 */

export const STEP_UP_MAX_AGE_MS = 10 * 60_000;

/** The refusal apps show when a fresh factor is missing (the console asks for a code). */
export const STEP_UP_REQUIRED =
  "confirm with a code from your authenticator app or by email, or sign in again with your passkey";

export function hasFreshSecondFactor(
  a: Pick<AuthData, "secondFactorAt" | "actingFor"> & Pick<Partial<AuthData>, "stepUpMinutes">,
  now = Date.now(),
): boolean {
  if (a.actingFor || !a.secondFactorAt) return false;
  const at = Date.parse(a.secondFactorAt);
  // A realm's own window (sign-in by realm, step e), never longer than an hour.
  const window =
    typeof a.stepUpMinutes === "number" && a.stepUpMinutes > 0
      ? Math.min(a.stepUpMinutes, 60) * 60_000
      : STEP_UP_MAX_AGE_MS;
  // A minute of clock skew either way; anything further in the future is not trusted.
  return Number.isFinite(at) && at <= now + 60_000 && now - at <= window;
}

/** `permission_denied` unless the caller proved a second factor in the last few minutes. */
export function requireFreshSecondFactor(a: Pick<AuthData, "secondFactorAt" | "actingFor">) {
  if (!hasFreshSecondFactor(a)) throw coded.permissionDenied("step_up_required", STEP_UP_REQUIRED);
}

/*
 * Second factor before money moments (row 20.7). A founder may skip the security step of the
 * onboarding journey, but connecting Stripe, reading payouts and exporting data need a passkey or
 * two-step verification on the account. Unlike the fresh check above this asks only "is there
 * one": the session signed in with a factor (`secondFactor` / `secondFactorAt`), or identity says
 * the account has one enrolled (`identity.secondFactorEnrolled`, so enrolling unblocks the very
 * next request without a new sign-in).
 *
 * Not applied — as identity/factor-enforcement.ts — to an Impersonation Session (the operator
 * passed the operator console's own factor rule, spec 046 5.3), to an academy API key (no person
 * signs in; the key's scope and permissions decide) or to AuthData the server built itself
 * (lib/synthetic-auth.ts: a `bearer` / `session_cookie` method with no session id, which the
 * authHandler never produces).
 *
 * The caller passes `identity.secondFactorEnrolled` itself: Encore attributes a
 * `~encore/clients` call to the service whose file makes it, so a shared lib file can't make it.
 */

/** Stable refusal: apps match the `second factor required` prefix and open their enrolment prompt. */
export const SECOND_FACTOR_ENROLMENT_REQUIRED =
  "second factor required: add a passkey or turn on two-step verification in Security first";

export type SecondFactorEnrolledCall = () => Promise<{ enrolled: boolean }>;

type FactorCaller = Pick<
  AuthData,
  "method" | "sessionID" | "secondFactor" | "secondFactorAt" | "actingFor"
>;

/** Whether the enrolment rule applies to this caller at all (a member's own sign-in). */
export function secondFactorRuleApplies(a: FactorCaller): boolean {
  if (a.actingFor || a.method === "api_key") return false;
  return a.method === "jwt" || !!a.sessionID;
}

/**
 * `permission_denied` (`SECOND_FACTOR_ENROLMENT_REQUIRED`) unless the caller's sign-in used a
 * second factor or their account has one enrolled. Call it after the permission check, so a
 * member without the permission learns nothing about the rule.
 */
export async function requireEnrolledSecondFactor(
  a: FactorCaller,
  ask: SecondFactorEnrolledCall,
): Promise<void> {
  if (!secondFactorRuleApplies(a)) return;
  // A code emailed for a step-up confirms an action; it is not an enrolled factor.
  if (a.secondFactor ? a.secondFactor !== "email_code" : a.secondFactorAt) return;
  if ((await ask()).enrolled) return;
  throw coded.permissionDenied(
    "second_factor_enrolment_required",
    SECOND_FACTOR_ENROLMENT_REQUIRED,
  );
}
