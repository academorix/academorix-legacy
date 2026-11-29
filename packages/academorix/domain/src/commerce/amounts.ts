import type { IsoDate } from "../core/ids";

/*
 * Integer arithmetic for money in minor units. Every function takes and returns
 * integers; percentages are basis points (1 bp = 0.01%). Rounding is half-up on the
 * absolute value (so +x and −x round symmetrically) — the rule ZATCA and the UAE FTA
 * accept for line-level VAT.
 */

export function assertMinor(n: number, what = "amount"): void {
  if (!Number.isSafeInteger(n)) throw new Error(`${what} must be integer minor units`);
}

/** `amount × num / den`, rounded half-up away from zero, in integers only. */
export function mulDivRound(amount: number, num: number, den: number): number {
  assertMinor(amount);
  const sign = Math.sign(amount) * Math.sign(num) * Math.sign(den);
  const a = BigInt(Math.abs(amount)) * BigInt(Math.abs(num));
  const d = BigInt(Math.abs(den));
  const q = (a * 2n + d) / (2n * d);
  return sign * Number(q);
}

/** `amount × bps / 10 000`, half-up. */
export function bpsOf(amountMinor: number, bps: number): number {
  return mulDivRound(amountMinor, bps, 10_000);
}

/**
 * Split `total` into `parts` integers that sum exactly to `total`; the remainder
 * goes to the first parts (so an instalment plan never loses or invents a fils).
 */
export function splitEvenly(total: number, parts: number): number[] {
  assertMinor(total);
  if (!Number.isInteger(parts) || parts < 1) throw new Error("parts must be a positive integer");
  const base = Math.trunc(total / parts);
  let rest = total - base * parts;
  return Array.from({ length: parts }, () => {
    const step = rest > 0 ? 1 : rest < 0 ? -1 : 0;
    rest -= step;
    return base + step;
  });
}

/** Whole days from `from` to `to` (UTC calendar dates). */
export function daysFrom(from: IsoDate, to: IsoDate): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

export function addDaysIso(d: IsoDate, days: number): IsoDate {
  return new Date(Date.parse(`${d}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

/** Same day `months` later, clamped to the month's end (Jan 31 + 1 → Feb 28/29). */
export function addMonthsIso(d: IsoDate, months: number): IsoDate {
  const [y, m, day] = d.split("-").map(Number) as [number, number, number];
  const target = new Date(Date.UTC(y, m - 1 + months, 1));
  const last = new Date(
    Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0),
  ).getUTCDate();
  target.setUTCDate(Math.min(day, last));
  return target.toISOString().slice(0, 10);
}

/*
 * Providers that need amounts to end in 0 (Stripe: BHD, JOD, KWD, OMR, TND have three decimals but
 * only whole hundredths are accepted). ONE rule, decided here and applied where a price is entered
 * and where an invoice total is computed (`computeTax`), so the screen, the document and the card
 * charge all show the same number. A charge is never rounded at charge time: an amount that does
 * not end in 0 is refused (`providerAmountProblem`), not silently changed.
 */
const THREE_DECIMAL_STEP_CURRENCIES = new Set(["BHD", "JOD", "KWD", "OMR", "TND"]);

/** The smallest unit a card provider takes for `currency`, in minor units (10 for KWD / BHD / OMR, else 1). */
export function providerStepMinor(currency: string | undefined | null): number {
  return currency && THREE_DECIMAL_STEP_CURRENCIES.has(currency.toUpperCase()) ? 10 : 1;
}

/** `minor` rounded half-up (away from zero) to a multiple of `step`. */
export function roundToStepMinor(minor: number, step: number): number {
  if (step <= 1) return minor;
  return mulDivRound(minor, 1, step) * step;
}

/** Why `amountMinor` cannot be sent to a card provider in `currency`, or null when it can. */
export function providerAmountProblem(amountMinor: number, currency: string): string | null {
  const step = providerStepMinor(currency);
  if (step > 1 && amountMinor % step !== 0)
    return `Card payments in ${currency.toUpperCase()} must end in 0 (the card provider's rule). Change the amount to a multiple of ${step} minor units.`;
  return null;
}

/*
 * The academy's calendar day (money audit D-L6): a document issued in Dubai at 02:00 on 1 January is
 * dated 1 January, not the UTC 31 December. The zone follows the invoicing entity's country.
 */
const TIMEZONE_BY_COUNTRY: Readonly<Record<string, string>> = {
  AE: "Asia/Dubai",
  SA: "Asia/Riyadh",
  BH: "Asia/Bahrain",
  OM: "Asia/Muscat",
  KW: "Asia/Kuwait",
  QA: "Asia/Qatar",
  EG: "Africa/Cairo",
};

export const timezoneForCountry = (country: string | null | undefined): string =>
  (country && TIMEZONE_BY_COUNTRY[country.toUpperCase()]) || "Asia/Dubai";

/** `YYYY-MM-DD` of `now` in `timeZone` (default: the country's zone). */
export function localDateIn(now: Date, timeZone: string): IsoDate {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
  return parts as IsoDate;
}
