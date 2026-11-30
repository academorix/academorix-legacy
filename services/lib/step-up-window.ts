/*
 * One confirmation window (auth realm r2, verifier item 6). A realm's sign-in policy says how long
 * a step-up counts (`stepUp.minutes`: 5, 10 or 30 on board F's choices; 1 to 60 allowed); identity's
 * authHandler copies it into `AuthData.stepUpMinutes`. The server judges a second-factor step-up
 * and a single sign-on step-up by that same number, the one Oversight's dialog and fixture show, so
 * the app never promises 30 minutes while the server refuses after 10. Without a realm number the
 * platform default of ten minutes applies. Pure, so it is tested without the Encore runtime
 * (step-up-window.test.ts); lib/step-up.ts applies it.
 */

import type { ErrorCode } from "@academorix/domain";

/** The window when the realm says nothing (board F: "and again after 10 minutes"). */
export const DEFAULT_STEP_UP_MINUTES = 10;

/** The longest window any realm may set. */
export const MAX_STEP_UP_MINUTES = 60;

/** Clock skew tolerated for a stamp in the future. */
export const STEP_UP_FUTURE_SKEW_MS = 60_000;

/** The window in milliseconds for a realm's `stepUp.minutes` (the default when unset or invalid). */
export function stepUpWindowMs(minutes: number | null | undefined): number {
  const m =
    typeof minutes === "number" && Number.isFinite(minutes) && minutes > 0
      ? Math.min(minutes, MAX_STEP_UP_MINUTES)
      : DEFAULT_STEP_UP_MINUTES;
  return m * 60_000;
}

/** Whether a step-up proved at `atIso` still counts at `now` in a window of `minutes`. */
export function stillConfirmed(
  atIso: string | null | undefined,
  minutes: number | null | undefined,
  now: number,
): boolean {
  if (!atIso) return false;
  const at = Date.parse(atIso);
  return (
    Number.isFinite(at) && at <= now + STEP_UP_FUTURE_SKEW_MS && now - at <= stepUpWindowMs(minutes)
  );
}

/**
 * The stable code of the refusal before a record that names a person (board AuthRealmStates F,
 * `permission_denied`): the Oversight contract's own reason word, so the server and the screens
 * name it alike (ACA-2630, CTO option A, 30 Nov 2026). lib/step-up.ts `requireFreshSsoStepUp`
 * throws it; sso-reauth-code.test.ts fails when it and the contract's reason drift apart. Here,
 * not in step-up.ts, so a test reads it without the Encore runtime.
 */
export const SSO_STEP_UP_REFUSAL_CODE = "sso_reauth_required" satisfies ErrorCode;
