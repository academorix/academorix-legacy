import { isSignInMethod, type SignInMethod } from "@academorix/domain";

import { countryCode } from "./account-events";

/*
 * The personal sign-in history (ACA-2771; BL 12.10): the pure rules. One row per sign-in and per
 * refused password try of the account (`sign_in_events`, migrations 16 and 47), kept 90 days: the
 * time, the coarse device label ("Chrome", "macOS"), how it was made (a method word), the edge's
 * country (an ISO code: never a city or an IP address) and the outcome. Only the person reads it
 * (`GET /identity/me/security/history`); an academy's `audit.view` staff read their own members'
 * sign-ins (`GET /identity/security/sign-ins`) without the refused tries.
 */

/** How long a row is kept and shown: the last 90 days. */
export const SIGN_IN_HISTORY_DAYS = 90;

/** A literal union (not derived from the list): Encore's API parser reads it on the wire. */
export type SignInOutcome = "succeeded" | "password_failed" | "locked";
export const SIGN_IN_OUTCOMES: readonly SignInOutcome[] = [
  "succeeded",
  "password_failed",
  "locked",
];

/** The oldest time the history shows at `now`. */
export function historySince(now: number): Date {
  return new Date(now - SIGN_IN_HISTORY_DAYS * 24 * 60 * 60_000);
}

/** A stored method word, or null for anything that is not one. */
export function historyMethodOf(raw: unknown): SignInMethod | null {
  return isSignInMethod(raw) ? raw : null;
}

/** A stored outcome word ("succeeded" for anything unknown: older rows have none). */
export function historyOutcomeOf(raw: unknown): SignInOutcome {
  return SIGN_IN_OUTCOMES.find((o) => o === raw) ?? "succeeded";
}

/** A stored country code, or null (unknown, Tor, anything malformed). */
export const historyCountryOf = (raw: unknown): string | null =>
  typeof raw === "string" ? countryCode(raw) : null;

/** A wrong password's row: the try that paused password sign-in reads "locked". */
export function wrongPasswordOutcome(
  attempt: number,
  max: number,
): Exclude<SignInOutcome, "succeeded"> {
  return attempt >= max ? "locked" : "password_failed";
}
