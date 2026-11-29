import { currencyExponent, formatMoney, money } from "@academorix/domain";

/*
 * Money is integer minor units everywhere (AGENTS.md rule 3). A figure is shown with the shared
 * `format.money({ amountMinor, currency })` and never divided into a float; the one place a
 * person types an amount is turned into minor units here, with the currency's own digits (the
 * domain's `currencyExponent`: 2 for most, 3 for BHD, KWD, OMR and JOD).
 */

/**
 * An amount in integer minor units as text, through the domain's `formatMoney`: the currency's own
 * digits (two for most, three for BHD, KWD, OMR and JOD), never a division by 100.
 */
export function formatMinor(amountMinor: number, currency: string, locale = "en"): string {
  return formatMoney(money(amountMinor, currency), locale);
}

/**
 * The minor units of an amount typed in major units (`12.5` USD is `1250`). The digits are cut at
 * the currency's own and read as a whole number, so there is no float multiplication to round
 * (`1.005 * 100` is `100.49999999999999`). Anything that is not a finite number is `0`: the server
 * answers what is missing.
 */
export function toMinorUnits(major: number, currency: string): number {
  if (!Number.isFinite(major)) return 0;
  const exponent = currencyExponent(currency);
  const text = major.toFixed(exponent);
  return Number(exponent === 0 ? text : text.replace(".", ""));
}
