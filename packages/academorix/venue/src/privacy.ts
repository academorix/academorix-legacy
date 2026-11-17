/*
 * A venue model holds places, never a person (D7, ADR 0058). The names of places are free text, so this guard
 * refuses the two things a person types by mistake into a name: an email address and a phone number. Pure, no
 * dependencies; the facilities service uses the same function for the version note, so there is one rule.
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

/** Arabic-Indic, Persian and full-width digits written as the ASCII digits they mean. */
const toAsciiDigits = (text: string): string =>
  text.replace(/[\u0660-\u0669\u06f0-\u06f9\uff10-\uff19]/g, (c) => {
    const n = c.charCodeAt(0);
    return String(n >= 0xff10 ? n - 0xff10 : n >= 0x06f0 ? n - 0x06f0 : n - 0x0660);
  });

/** Does this free text hold an email address, a link with credentials or a phone-number-like run of digits? */
export function holdsContact(input: string): boolean {
  const text = toAsciiDigits(input);
  if (EMAIL.test(text) || URL_WITH_CREDENTIALS.test(text)) return true;
  const runs = text.replace(ISO_DATE, " ").match(DIGIT_RUN) ?? [];
  return runs.some((run) => run.replace(/\D/g, "").length >= PHONE_DIGITS);
}

/** The largest number a spec may hold (a size, a count, a height): far below a phone number's digits. */
export const SPEC_MAX = 1000;
