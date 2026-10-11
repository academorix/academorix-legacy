/*
 * PII redaction before any text reaches a model provider. The product's context builders
 * already allow-list fields (names, counts, dates — never contact details or document
 * numbers); this is the engine's second line for whatever a person typed: e-mail addresses,
 * phone / card / identity-document numbers and IBANs become placeholders. Pure, so it is
 * tested without Encore.
 */

const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9-]+(?:\.[A-Z0-9-]+)*\.[A-Z]{2,}/gi;
const IBAN = /\b[A-Z]{2}\d{2}(?:[ ]?[A-Z0-9]{4}){3,7}(?:[ ]?[A-Z0-9]{1,4})?\b/g;
// A run of digits and separators; replaced only when it holds 9+ digits (dates have 8).
const NUMBER_RUN = /\+?\d[\d ().-]{6,}\d/g;

export interface Redacted {
  text: string;
  /** How many values were replaced (metered and audited as a count, never the values). */
  count: number;
}

export function redactPii(input: string): Redacted {
  let count = 0;
  const text = input
    .replace(EMAIL, () => {
      count++;
      return "[email]";
    })
    .replace(IBAN, () => {
      count++;
      return "[iban]";
    })
    .replace(NUMBER_RUN, (m) => {
      if (m.replace(/\D/g, "").length < 9) return m;
      count++;
      return "[number]";
    });
  return { text, count };
}
