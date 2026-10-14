import type { IsoDate } from "../ids";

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
