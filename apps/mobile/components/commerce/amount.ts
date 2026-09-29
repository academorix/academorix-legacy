import { currencyExponent } from "@academorix/domain";

/*
 * Amount text ⇄ integer minor units, with string + integer arithmetic only — a typed
 * "12.5" never becomes a float in state. Accepts "." or "," as the decimal mark.
 */

/** "12.50" → 1250 (AED); null when it isn't a valid amount for the currency. */
export function parseMinor(text: string, currency: string): number | null {
  const exp = currencyExponent(currency);
  const t = text
    .trim()
    .replace(/[\s ]/g, "")
    .replace(/,(?=\d{1,3}$)/, ".")
    .replace(/,/g, "");
  const m = /^(\d*)(?:\.(\d*))?$/.exec(t);
  if (!m || (m[1] === "" && (m[2] ?? "") === "")) return null;
  const whole = m[1] ?? "";
  const frac = m[2] ?? "";
  if (frac.length > exp) return null;
  const digits = `${whole}${frac.padEnd(exp, "0")}`.replace(/^0+(?=\d)/, "");
  const n = Number(digits || "0");
  return Number.isSafeInteger(n) ? n : null;
}

/** 1250 (AED) → "12.50"; for pre-filling an amount field. */
export function minorToInput(minor: number, currency: string): string {
  const exp = currencyExponent(currency);
  const s = String(Math.abs(Math.trunc(minor))).padStart(exp + 1, "0");
  const whole = s.slice(0, s.length - exp);
  const frac = s.slice(s.length - exp);
  return `${minor < 0 ? "-" : ""}${whole}${exp > 0 ? `.${frac}` : ""}`;
}

/** Half of an amount, rounded down to a whole minor unit. */
export const halfOf = (minor: number): number => Math.floor(minor / 2);
