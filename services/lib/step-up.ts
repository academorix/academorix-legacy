import type { AuthData } from "./auth-data";
import { coded } from "./errors";
import {
  DEFAULT_STEP_UP_MINUTES,
  SSO_STEP_UP_REFUSAL_CODE,
  stillConfirmed,
} from "./step-up-window";

/*
 * Fresh second factor (docs/policies/tenant-erasure.md): a destructive owner action needs a
 * factor proved in the last few minutes, at sign-in or with POST /identity/me/step-up.
 * `AuthData.secondFactorAt` is set only by identity's authHandler from the session row.
 */

export const STEP_UP_MAX_AGE_MS = DEFAULT_STEP_UP_MINUTES * 60_000;

/** The refusal apps show when a fresh factor is missing (the console asks for a code). */
export const STEP_UP_REQUIRED =
  "confirm with a code from your authenticator app or by email, or sign in again with your passkey";

export function hasFreshSecondFactor(
  a: Pick<AuthData, "secondFactorAt" | "actingFor"> & Pick<Partial<AuthData>, "stepUpMinutes">,
  now = Date.now(),
): boolean {
  if (a.actingFor) return false;
  // A realm's own window (sign-in by realm, step e; step-up-window.ts), never longer than an hour;
  // a minute of clock skew either way, anything further in the future is not trusted.
  return stillConfirmed(a.secondFactorAt, a.stepUpMinutes, now);
}

/** `permission_denied` unless the caller proved a second factor in the last few minutes. */
export function requireFreshSecondFactor(a: Pick<AuthData, "secondFactorAt" | "actingFor">) {
  if (!hasFreshSecondFactor(a)) throw coded.permissionDenied("step_up_required", STEP_UP_REQUIRED);
}

/*
 * Closing the academy (tenancy/erasure.ts) is not confirmed with a code mailed to the member's own
 * address (the emailed step-up, identity/step-up.ts: a stolen session plus the mailbox would be
 * enough). It needs a factor proved by an authenticator app, a backup code or a passkey: the
 * session's `secondFactor` records which one confirmed the step-up (the emailed code always
 * records `email_code`, never an older label). No ownership-transfer endpoint exists yet: when one
 * is built it must call `requireFreshStrongSecondFactor` too. The site editor's step-up actions
 * (take the site offline, back to the classic site, revoke a widget key) keep accepting the
 * emailed code through `requireFreshSecondFactor`, unchanged.
 */

/** The factors that are not the mailbox: what `requireFreshStrongSecondFactor` accepts. */
export const STRONG_SECOND_FACTORS = ["totp", "backup_code", "passkey"] as const;

/** The refusal for a member with nothing but the mailbox: the console shows `error.code.<code>`. */
export const STEP_UP_AUTHENTICATOR_REQUIRED =
  "turn on an authenticator app or a passkey in Security first; a code sent by email can't confirm this action";

/** The refusal for a member who has one but has not proved it just now. */
export const STEP_UP_STRONG_REQUIRED =
  "confirm with a code from your authenticator app, a backup code, or sign in again with your passkey";

/** A fresh step-up (as `hasFreshSecondFactor`) that an authenticator app, a backup code or a passkey proved. */
export function hasFreshStrongSecondFactor(
  a: Pick<AuthData, "secondFactorAt" | "actingFor" | "secondFactor"> &
    Pick<Partial<AuthData>, "stepUpMinutes">,
  now = Date.now(),
): boolean {
  return (
    hasFreshSecondFactor(a, now) &&
    !!a.secondFactor &&
    (STRONG_SECOND_FACTORS as readonly string[]).includes(a.secondFactor)
  );
}

/**
 * `permission_denied` unless the caller proved an authenticator code, a backup code or a passkey
 * in the last few minutes; a code emailed to their own address does not count. A member with no
 * enrolled factor at all is told to turn one on (`step_up_authenticator_required`); one who has
 * a factor but no fresh proof gets `step_up_required`, so the console asks for it. The caller
 * passes `identity.secondFactorEnrolled` itself (see below: a shared lib file can't make the
 * call). If identity cannot answer the refusal is still a refusal, never a pass.
 */
export async function requireFreshStrongSecondFactor(
  a: Pick<AuthData, "secondFactorAt" | "actingFor" | "secondFactor"> &
    Pick<Partial<AuthData>, "stepUpMinutes">,
  ask: SecondFactorEnrolledCall,
): Promise<void> {
  if (hasFreshStrongSecondFactor(a)) return;
  // An operator never proves the member's factor, so there is nothing to turn on.
  if (a.actingFor) throw coded.permissionDenied("step_up_required", STEP_UP_STRONG_REQUIRED);
  let enrolled = true;
  try {
    enrolled = (await ask()).enrolled;
  } catch {
    // Unknown: fall through to the plain "confirm again" refusal.
  }
  if (!enrolled)
    throw coded.permissionDenied("step_up_authenticator_required", STEP_UP_AUTHENTICATOR_REQUIRED);
  throw coded.permissionDenied("step_up_required", STEP_UP_STRONG_REQUIRED);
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

/*
 * Single sign-on step-up (AuthRealmStates F, CTO 28 Nov 2026): in an authority's realm a record that
 * names a person opens only after the person confirmed again through the authority's own identity
 * provider ("Confirm with your <provider> account"), not on a recent sign-in or an authenticator
 * code. Identity stamps the session row (`ssoStepUpAt`) only when the provider's verified answer
 * names the person who asked, for the session that asked (identity sso-step-up.ts); the authHandler
 * reads it into AuthData. Board F: "and again after 10 minutes" is the default; the window is the
 * realm's own `stepUp.minutes` (AuthData.stepUpMinutes: 5, 10 or 30), the same number the apps
 * show (step-up-window.ts), never a hard-coded ten that disagrees with them.
 */

/** How long a single sign-on confirmation opens named records when the realm sets no window. */
export const SSO_STEP_UP_MAX_AGE_MS = DEFAULT_STEP_UP_MINUTES * 60_000;

/** The refusal apps show (Oversight opens "Confirm it's you to open this record"). */
export const SSO_STEP_UP_REQUIRED =
  "confirm with your organization's single sign-on before a record that names a person opens";

/**
 * Whether this session confirmed through its realm's single sign-on within the realm's window
 * (`stepUpMinutes`, ten minutes when unset). Never for an Impersonation Session (an operator never
 * proves the member's identity), never for a stamp from the future beyond a minute of clock skew.
 */
export function hasFreshSsoStepUp(
  a: Pick<AuthData, "actingFor"> & Pick<Partial<AuthData>, "ssoStepUpAt" | "stepUpMinutes">,
  now = Date.now(),
): boolean {
  if (a.actingFor) return false;
  return stillConfirmed(a.ssoStepUpAt, a.stepUpMinutes, now);
}

/**
 * `permission_denied` (`sso_reauth_required`, `SSO_STEP_UP_REFUSAL_CODE`: the Oversight contract's
 * reason word) unless the session confirmed through single sign-on just now.
 */
export function requireFreshSsoStepUp(
  a: Pick<AuthData, "actingFor"> & Pick<Partial<AuthData>, "ssoStepUpAt" | "stepUpMinutes">,
  now = Date.now(),
): void {
  if (!hasFreshSsoStepUp(a, now))
    throw coded.permissionDenied(SSO_STEP_UP_REFUSAL_CODE, SSO_STEP_UP_REQUIRED);
}
