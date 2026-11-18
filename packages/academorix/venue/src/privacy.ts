/*
 * A venue model holds places, never a person (D7, ADR 0058). The names of places are free text, so this guard
 * refuses the two things a person types by mistake into a name: an email address and a phone number. Pure, no
 * dependencies; the facilities service has its own guard for the version note (same idea, not imported).
 * Best effort, not proof: a name like "Court 12", "Padel 2A" or "5-a-side" stays valid.
 */

export const CONTACT_IN_NAME = "a name cannot hold an email address or a phone number";

/** Digits needed in one run to be taken for a phone number. */
export const PHONE_DIGITS = 7;

const EMAIL = /[^\s@]+@[^\s@]+\.[^\s@]+/;
/** A link with a user (and maybe a password) in front of the host: `https://name:secret@host`. */
const URL_WITH_CREDENTIALS = /[a-z][a-z0-9+.-]*:\/\/[^\s/@]+@/i;
/** ISO dates ("2026-11-17") are not numbers to ring. */
const ISO_DATE = /\b\d{4}-\d{2}-\d{2}\b/g;
/** Digits, optionally split by single spaces, dashes, dots or brackets, as people write a number. */
const DIGIT_RUN = /\+?\d(?:[\s().-]?\d)+/g;

/** Does this free text hold an email address, a link with credentials or a phone-number-like run of digits? */
export function holdsContact(text: string): boolean {
  if (EMAIL.test(text) || URL_WITH_CREDENTIALS.test(text)) return true;
  const runs = text.replace(ISO_DATE, " ").match(DIGIT_RUN) ?? [];
  return runs.some((run) => run.replace(/\D/g, "").length >= PHONE_DIGITS);
}

/** The largest number a spec may hold (a size, a count, a height): far below a phone number's digits. */
export const SPEC_MAX = 1000;
