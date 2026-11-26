import { currencyExponent } from "@academorix/domain";

/*
 * A public event's price as the Website editor shows and reads it (ADR-0021, row 15.22): kept as
 * integer minor units, typed as an amount. Moved here from the retired classic Settings → Website
 * editor (ACA-1189).
 */

/** `amountMinor` as the amount a person types: 15000 AED → "150", 50 USD → "0.50". */
export function minorToText(amountMinor: number, currency: string): string {
  const exp = currencyExponent(currency);
  const digits = String(Math.max(0, Math.trunc(amountMinor))).padStart(exp + 1, "0");
  const whole = digits.slice(0, -exp);
  const fraction = digits.slice(-exp);
  return /^0+$/.test(fraction) ? whole : `${whole}.${fraction}`;
}

/**
 * A typed amount as integer minor units, read digit by digit (never through a float). Null when
 * it is not an amount or has more decimals than the currency allows.
 */
export function textToMinor(text: string, currency: string): number | null {
  const exp = currencyExponent(currency);
  const m = /^(\d{1,9})(?:\.(\d*))?$/.exec(text.trim());
  if (!m) return null;
  const fraction = m[2] ?? "";
  if (fraction.length > exp) return null;
  return Number(`${m[1]}${fraction.padEnd(exp, "0")}`);
}
