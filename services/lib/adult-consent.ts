import { ageOn } from "@academorix/domain";

/*
 * R6 (ACA-2584, CTO ruling FIG-88, 28 Nov; main hotfix 1 Dec): from the athlete's 18th birthday a
 * guardian records or changes no consent kind for them; only the athlete's own decision counts.
 * Every service that takes a guardian's consent decision (safety's Consent Centre, people's
 * guardian-link consents) asks here, so the age rule and its failure mode are the same everywhere.
 * Decisions already on record are not touched: this only decides whether a NEW one is taken.
 */

/** The age from which an athlete decides every consent kind themself. */
export const ADULT_CONSENT_AGE = 18;

/**
 * The refusal a guardian (or staff recording a guardian's decision) sees for an athlete of 18 or
 * over, or of unknown age. Neutral: no name, no reason, no detail; the apps show the catalogue's
 * words for the stable code (`error.code.safety_adult_decides_consent` /
 * `error.code.people_adult_decides_consent`) and name the athlete only where the screen already
 * does, to their own guardian.
 */
export const ADULT_DECIDES_CONSENT = "This is now the athlete's own decision.";

/** The birth date as `YYYY-MM-DD`, from a stored text or date column; "" when there is none. */
function isoDay(dateOfBirth: unknown): string {
  if (dateOfBirth instanceof Date)
    return Number.isNaN(dateOfBirth.getTime()) ? "" : dateOfBirth.toISOString().slice(0, 10);
  return typeof dateOfBirth === "string" ? dateOfBirth.slice(0, 10) : "";
}

/**
 * May a guardian take a NEW consent decision for this athlete at `now`? Only while the athlete is a
 * child by a readable birth date: from the 18th birthday never, on any kind. The age is counted on
 * UTC calendar days (`ageOn`): refused from 00:00 UTC on the 18th birthday, allowed the day before;
 * someone born on 29 February turns 18 on 1 March in a year without one. FAILS CLOSED: a missing
 * or unreadable birth date refuses the guardian (unknown age is never read as a child here).
 */
export function guardianDecidesConsent(dateOfBirth: unknown, now: Date = new Date()): boolean {
  const age = readableAge(dateOfBirth, now);
  return age !== null && age < ADULT_CONSENT_AGE;
}

/**
 * Does the athlete decide their consents themself at `now`? Only from the 18th birthday by a
 * readable birth date (the same UTC calendar days as `guardianDecidesConsent`). A missing or
 * unreadable birth date answers false here too: with no readable age NOBODY's decision is taken.
 */
export function athleteDecidesConsent(dateOfBirth: unknown, now: Date = new Date()): boolean {
  const age = readableAge(dateOfBirth, now);
  return age !== null && age >= ADULT_CONSENT_AGE;
}

/** The age on UTC calendar days at `now`, or null when the birth date is missing or unreadable. */
function readableAge(dateOfBirth: unknown, now: Date): number | null {
  const day = isoDay(dateOfBirth);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const age = ageOn(day, now);
  return Number.isFinite(age) ? age : null;
}
