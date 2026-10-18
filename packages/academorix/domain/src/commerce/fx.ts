import { currencyExponent } from "../billing";

/*
 * Reporting-currency conversion (row 2.48, decision D-2): a rate is frozen on each invoice /
 * refund at transaction time and never recomputed. Rates here are major units of the target per
 * one major unit of the source; amounts stay integer minor units.
 */

/** GCC currencies pegged to the US dollar (units per 1 USD) — ECB does not quote them. */
export const USD_PEGS: Readonly<Record<string, number>> = {
  AED: 3.6725,
  SAR: 3.75,
  QAR: 3.64,
  BHD: 0.376,
  OMR: 0.3845,
};

export interface EcbDaily {
  day: string;
  /** Units of each currency per 1 EUR (EUR itself = 1). */
  perEur: Record<string, number>;
}

/** Parse ECB's `eurofxref-daily.xml`; null when it has no dated cube. */
export function parseEcbDaily(xml: string): EcbDaily | null {
  const day = /time=['"](\d{4}-\d{2}-\d{2})['"]/.exec(xml)?.[1];
  if (!day) return null;
  const perEur: Record<string, number> = { EUR: 1 };
  for (const m of xml.matchAll(/currency=['"]([A-Z]{3})['"]\s+rate=['"]([\d.]+)['"]/g)) {
    const rate = Number(m[2]);
    if (rate > 0) perEur[m[1]!] = rate;
  }
  return { day, perEur };
}

function perEurOf(perEur: Readonly<Record<string, number>>, c: string): number | null {
  if (perEur[c]) return perEur[c]!;
  const peg = USD_PEGS[c];
  return peg && perEur.USD ? peg * perEur.USD : null;
}

/** Major units of `to` per 1 major unit of `from` (8 decimals); null when either is unquoted. */
export function crossRate(
  perEur: Readonly<Record<string, number>>,
  from: string,
  to: string,
): number | null {
  if (from === to) return 1;
  const f = perEurOf(perEur, from);
  const t = perEurOf(perEur, to);
  return f && t ? Math.round((t / f) * 1e8) / 1e8 : null;
}

/** Convert minor units at a major-unit rate (exponents differ: BHD 3, AED 2), half away from 0. */
export function convertMinor(amountMinor: number, from: string, to: string, rate: number): number {
  const v =
    (Math.abs(amountMinor) * rate * 10 ** currencyExponent(to)) / 10 ** currencyExponent(from);
  return Math.sign(amountMinor) * Math.round(v);
}
