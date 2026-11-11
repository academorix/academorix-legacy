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
  "confirm with a code from your authenticator app, or sign in again with your passkey";

export function hasFreshSecondFactor(
  a: Pick<AuthData, "secondFactorAt" | "actingFor">,
  now = Date.now(),
): boolean {
  if (a.actingFor || !a.secondFactorAt) return false;
  const at = Date.parse(a.secondFactorAt);
  // A minute of clock skew either way; anything further in the future is not trusted.
  return Number.isFinite(at) && at <= now + 60_000 && now - at <= STEP_UP_MAX_AGE_MS;
}

/** `permission_denied` unless the caller proved a second factor in the last few minutes. */
export function requireFreshSecondFactor(a: Pick<AuthData, "secondFactorAt" | "actingFor">) {
  if (!hasFreshSecondFactor(a)) throw coded.permissionDenied("step_up_required", STEP_UP_REQUIRED);
}
