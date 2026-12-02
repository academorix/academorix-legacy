/**
 * Personal data in free text (ADR 0083 A6 and section 6 "The data boundary"): an email address,
 * a phone number or a prefixed Academorix id (`ath_`, `per_`, `usr_` …, every prefix of
 * `@academorix/domain` ids.ts).
 *
 * The Worker replaces each with a placeholder before the question leaves it; the corpus builder
 * refuses a page that carries one. Pure.
 */

import { ID_PREFIX } from "../../../../packages/academorix/domain/src/core/ids.ts";

/** What kind of personal data a text holds. */
export type PersonalDataKind = "email" | "phone" | "id";

const EMAIL = /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+/gu;
/** A run of digits with phone punctuation; counted as a phone at nine digits or more. */
const PHONE_CANDIDATE = /\+?[\d٠-٩۰-۹][\d٠-٩۰-۹ ().-]{6,22}[\d٠-٩۰-۹]/g;
const DIGIT = /[\d٠-٩۰-۹]/g;
const PREFIXES = [...new Set(Object.values(ID_PREFIX))].sort((a, b) => b.length - a.length);
const PREFIXED_ID = new RegExp(`\\b(?:${PREFIXES.join("|")})_[A-Za-z0-9]{4,}\\b`, "g");

const isPhone = (s: string): boolean => (s.match(DIGIT)?.length ?? 0) >= 9;

/** The kinds of personal data in a text (empty: none found). */
export function findPersonalData(text: string): PersonalDataKind[] {
  const found = new Set<PersonalDataKind>();
  if (text.match(EMAIL)) found.add("email");
  if ((text.match(PHONE_CANDIDATE) ?? []).some(isPhone)) found.add("phone");
  if (text.match(PREFIXED_ID)) found.add("id");
  return [...found];
}

/** The question with every email address, phone number and prefixed id replaced. */
export function scrubQuestion(text: string): string {
  return text
    .replace(EMAIL, "[email]")
    .replace(PREFIXED_ID, "[id]")
    .replace(PHONE_CANDIDATE, (m) => (isPhone(m) ? "[phone]" : m));
}
