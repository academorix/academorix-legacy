import type { AuthData } from "./auth-data";
import { coded } from "./errors";
import {
  DEFAULT_STEP_UP_MINUTES,
  SSO_STEP_UP_REFUSAL_CODE,
  stillConfirmed,
} from "./step-up-window";
import { emailedCodeCounts, hasFresh, type FreshCaller, type FreshKind } from "./step-up-rule";

export {
  emailedCodeCounts,
  freshWindowMs,
  hasFresh,
  STEP_UP_MAX_AGE_MS,
  STEP_UP_MAX_WINDOW_MINUTES,
  STRONG_SECOND_FACTORS,
  type FreshCaller,
  type FreshKind,
} from "./step-up-rule";

/*
 * Fresh second factor: ONE contract for every act that needs "confirm it's you" (ACA-2769).
 *
 *   await requireFresh(a, "standard" | "strong", { windowMinutes, enrolled })
 *
 * A factor proved in the last few minutes, at sign-in or with POST /identity/me/step-up (a code,
 * a backup code, the emailed code) or POST /identity/me/step-up/passkey/verify. The proof lives on
 * the session row (`secondFactorAt` and which factor, `secondFactor`), and reaches AuthData only
 * through identity's authHandler: from the session row for a cookie or bearer session, from the
 * access JWT's claims for the phone app (the JWT is minted from the session row, so the app mints
 * a new one after a step-up).
 *
 *   - `strong`: an authenticator code, a backup code or a passkey. Never the code emailed to the
 *     member's own address (a stolen session plus the mailbox would be enough). For acts that make
 *     a credential or change how the account is proved: API keys, factors, closing the academy.
 *   - `standard`: any of those, or the emailed code, but the emailed code only for a member: never
 *     for an operator, an Oversight official (authority principal), or while a realm's second
 *     factor is due (`realmFactorDue`). For them `standard` means `strong`.
 *   - the window: 10 minutes by default; a realm's own `stepUpMinutes` (sign-in by realm, step e)
 *     and the act's own `windowMinutes` may shorten it (the shorter one wins), never past an hour.
 *   - never inside an Impersonation Session (an operator never proves the member's factor).
 *   - a proof dated more than a minute in the future is not trusted (clock skew).
 *
 * The refusal is `permission_denied` with a stable code the apps key on: `step_up_required` (open
 * "Confirm it's you" and retry) or `step_up_authenticator_required` (the member has nothing but the
 * mailbox and the act needs more: turn on an authenticator or a passkey first). The latter is said
 * only when the caller passes `enrolled` (`identity.secondFactorEnrolled`): a shared lib file can't
 * make the call (Encore attributes a `~encore/clients` call to the service whose file makes it). If
 * identity cannot answer, the refusal is the plain `step_up_required`, never a pass.
 */

/** The refusal apps show when a fresh factor is missing (the console asks for a code). */
export const STEP_UP_REQUIRED =
  "confirm with a code from your authenticator app or by email, or sign in again with your passkey";

/** The refusal for a member with nothing but the mailbox: the console shows `error.code.<code>`. */
export const STEP_UP_AUTHENTICATOR_REQUIRED =
  "turn on an authenticator app or a passkey in Security first; a code sent by email can't confirm this action";

/** The refusal for a member who has one but has not proved it just now. */
export const STEP_UP_STRONG_REQUIRED =
  "confirm with a code from your authenticator app, a backup code, or sign in again with your passkey";

export type SecondFactorEnrolledCall = () => Promise<{ enrolled: boolean }>;

export interface FreshOptions {
  /** The act's own window in minutes (shorter than the default or the realm's wins). */
  windowMinutes?: number;
  /** `identity.secondFactorEnrolled`, so a member with nothing to prove is told to turn one on. */
  enrolled?: SecondFactorEnrolledCall;
  /** For tests. */
  now?: number;
}

/**
 * `permission_denied` unless the caller proved a factor that counts for `kind` in the window.
 * See the header for the refusal codes.
 */
export async function requireFresh(
  a: FreshCaller,
  kind: FreshKind,
  opts: FreshOptions = {},
): Promise<void> {
  if (hasFresh(a, kind, opts)) return;
  const message = kind === "strong" ? STEP_UP_STRONG_REQUIRED : STEP_UP_REQUIRED;
  // An operator never proves the member's factor, so there is nothing to turn on.
  if (a.actingFor || !opts.enrolled) throw coded.permissionDenied("step_up_required", message);
  // Only an act the mailbox can't confirm can leave a member with nothing to offer.
  if (emailedCodeCounts(a, kind)) throw coded.permissionDenied("step_up_required", message);
  let enrolled = true;
  try {
    enrolled = (await opts.enrolled()).enrolled;
  } catch {
    // Unknown: the plain "confirm again" refusal.
  }
  if (!enrolled)
    throw coded.permissionDenied("step_up_authenticator_required", STEP_UP_AUTHENTICATOR_REQUIRED);
  throw coded.permissionDenied("step_up_required", message);
}

/** `hasFresh(a, "standard")`, kept for the callers that ask it by this name. */
export function hasFreshSecondFactor(a: FreshCaller, now = Date.now()): boolean {
  return hasFresh(a, "standard", { now });
}

/**
 * `permission_denied` unless the caller proved a second factor in the last few minutes (a
 * `standard` act; synchronous, for the callers that need no enrolment answer). The site editor's
 * step-up actions (take the site offline, back to the classic site, revoke a widget key) keep
 * accepting a member's emailed code through it, unchanged.
 */
export function requireFreshSecondFactor(a: FreshCaller): void {
  if (!hasFresh(a, "standard")) throw coded.permissionDenied("step_up_required", STEP_UP_REQUIRED);
}

/** `hasFresh(a, "strong")`, kept for the callers that ask it by this name. */
export function hasFreshStrongSecondFactor(a: FreshCaller, now = Date.now()): boolean {
  return hasFresh(a, "strong", { now });
}

/**
 * `requireFresh(a, "strong", { enrolled: ask })`: closing the academy (tenancy/erasure.ts),
 * resetting someone else's second step, and an ownership transfer's offer and accept (ACA-2774:
 * iam ownership-transfer.ts, tenancy org-ownership-transfer.ts).
 */
export async function requireFreshStrongSecondFactor(
  a: FreshCaller,
  ask: SecondFactorEnrolledCall,
): Promise<void> {
  await requireFresh(a, "strong", { enrolled: ask });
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
 * (platform/service-kit/synthetic-auth.ts: a `bearer` / `session_cookie` method with no session handle, which the
 * authHandler never produces).
 *
 * The caller passes `identity.secondFactorEnrolled` itself: Encore attributes a
 * `~encore/clients` call to the service whose file makes it, so a shared lib file can't make it.
 */

/** Stable refusal: apps match the `second factor required` prefix and open their enrolment prompt. */
export const SECOND_FACTOR_ENROLMENT_REQUIRED =
  "second factor required: add a passkey or turn on two-step verification in Security first";

type FactorCaller = Pick<
  AuthData,
  "method" | "sessionRef" | "secondFactor" | "secondFactorAt" | "actingFor"
>;

/** Whether the enrolment rule applies to this caller at all (a member's own sign-in). */
export function secondFactorRuleApplies(a: FactorCaller): boolean {
  if (a.actingFor || a.method === "api_key") return false;
  return a.method === "jwt" || !!a.sessionRef;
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
