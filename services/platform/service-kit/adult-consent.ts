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
 * over. The words are the English catalogue's for the stable code
 * (`error.code.safety_adult_decides_consent` in packages/figentra/i18n/assets/lang/en.json, the
 * source; CTO 2 Dec: development's wording), checked equal by __tests__/adult-consent.test.ts. No
 * name and no detail of the athlete; the apps show the catalogue's words for the code.
 */
export const ADULT_DECIDES_CONSENT =
  "From 18 an athlete decides their own consents, in their own Consent Centre. Their earlier answers stand until they do.";

/**
 * The refusal for an athlete whose birth date is missing or unreadable: who decides can't be told,
 * so nobody's new decision is taken (fails closed). A reason of its own, never folded into the
 * adult one. The English words for `error.code.safety_consent_age_unreadable` (since ACA-3070 in the
 * public `errors` namespace, packages/academorix/domain/assets/lang/en/errors.json; also checked equal
 * by the test).
 */
export const CONSENT_AGE_UNREADABLE =
  "We couldn't check who decides this consent just now. Try again in a moment.";

/** Who decides a consent by the birth date: a guardian for a `child`; never for `adult` or `unknown`. */
export type ConsentDeciderAge = "child" | "adult" | "unknown";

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
  return consentDeciderAge(dateOfBirth, now) === "child";
}

/**
 * The same rule with its reason kept (CTO 2 Dec, R6): `child` by a readable birth date under 18,
 * `adult` by a readable one of 18 or over, `unknown` for a missing or unreadable one. A refusal
 * names `adult` and `unknown` with their own codes, so the two are never collapsed.
 */
export function consentDeciderAge(dateOfBirth: unknown, now: Date = new Date()): ConsentDeciderAge {
  const day = isoDay(dateOfBirth);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return "unknown";
  const age = ageOn(day, now);
  if (!Number.isFinite(age)) return "unknown";
  return age < ADULT_CONSENT_AGE ? "child" : "adult";
}
