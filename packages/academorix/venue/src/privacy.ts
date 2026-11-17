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
/** Dates are not numbers to ring: 2026-11-17, 2026/11/17, 17.11.2026 (any of - / . between the parts). */
const DATES = /\b\d{4}[-/.]\d{1,2}[-/.]\d{1,2}\b|\b\d{1,2}[-/.]\d{1,2}[-/.]\d{4}\b/g;
/** Digits, optionally split by spaces, brackets, dots, dashes, slashes or underscores, as people write a number. */
const DIGIT_RUN = /\+?\d(?:[\s().\-/_]*\d)+/g;
/** Invisible format characters (zero-width spaces and joiners, soft hyphens, direction marks): people hide digits with them. */
const INVISIBLE = /[\p{Cf}\u00ad]/gu;

/**
 * Every Unicode decimal digit (Arabic-Indic, Persian, Devanagari, Bengali, full-width, mathematical…) as the ASCII digit
 * it means. Decimal digits come in blocks of ten: the value is the place in its block.
 */
const toAsciiDigits = (text: string): string =>
  text.replace(/\p{Nd}/gu, (c) => {
    let cp = c.codePointAt(0)!;
    if (cp >= 0x30 && cp <= 0x39) return c;
    const at = cp;
    while (/\p{Nd}/u.test(String.fromCodePoint(cp - 1))) cp--;
    return String((at - cp) % 10);
  });

/** Does this free text hold an email address, a link with credentials or a phone-number-like run of digits? */
export function holdsContact(input: string): boolean {
  const text = toAsciiDigits(input.replace(INVISIBLE, ""));
  if (EMAIL.test(text) || URL_WITH_CREDENTIALS.test(text)) return true;
  const runs = text.replace(DATES, " ").match(DIGIT_RUN) ?? [];
  return runs.some((run) => run.replace(/\D/g, "").length >= PHONE_DIGITS);
}

/** The largest number a spec may hold (a size, a count, a height): far below a phone number's digits. */
export const SPEC_MAX = 1000;
