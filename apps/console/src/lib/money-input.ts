import { currencyExponent } from "@academorix/domain";

/*
 * A price typed in a text field, as integer minor units and back (AGENTS.md rule 3: money is
 * integer minor units, never floats). The exponent comes from the currency (`currencyExponent`:
 * AED 2, KWD 3), the maths is on digit strings, so nothing goes through a float. Arabic-Indic and
 * Persian digits and a comma as the decimal mark are accepted as typed. No imports at runtime
 * beyond the domain's exponent table.
 */

const DIGIT_SETS = [
  [0x0660, "Arabic-Indic"],
  [0x06f0, "Persian"],
] as const;

/** The typed text with every digit written 0 to 9. */
function latin(text: string): string {
  let out = "";
  for (const ch of text) {
    const code = ch.codePointAt(0)!;
    const set = DIGIT_SETS.find(([zero]) => code >= zero && code <= zero + 9);
    out += set ? String(code - set[0]) : ch;
  }
  return out;
}

/**
 * The typed price as minor units, or null when it isn't a plain amount: digits with at most the
 * currency's decimals, `.` or `,` or the Arabic decimal mark as the separator, nothing else.
 */
export function parseMinor(text: string, currency: string): number | null {
  const exp = currencyExponent(currency);
  const s = latin(text.trim()).replace(/[٫,]/g, ".");
  const m = /^(\d{1,12})(?:\.(\d*))?$/.exec(s);
  if (!m) return null;
  const fraction = m[2] ?? "";
  if (fraction.length > exp) return null;
  const minor = Number(`${m[1]}${fraction.padEnd(exp, "0")}`);
  return Number.isSafeInteger(minor) ? minor : null;
}

/** Minor units as the text field shows them: the currency's own decimals, Latin digits. */
export function minorToInput(minor: number, currency: string): string {
  const exp = currencyExponent(currency);
  const digits = String(Math.abs(minor)).padStart(exp + 1, "0");
  const whole = digits.slice(0, digits.length - exp);
  return `${minor < 0 ? "-" : ""}${whole}.${digits.slice(digits.length - exp)}`;
}
