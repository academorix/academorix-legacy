import { currencyExponent } from "../billing/billing";

/*
 * FX for reporting (decision D-2, rows 2.48 / 2.73). A card payment takes Stripe's own
 * balance-transaction rate; cash, transfer, manual payments and open invoices take the ECB daily
 * reference rate. The rate, its source and when it was fetched are frozen on the record at
 * transaction time — a report never recomputes a historic row. Rates are per major unit:
 * `amount(from) × rate = amount(to)`, the way Stripe's `exchange_rate` and the ECB quote them.
 */

/** `manual`: a rate the academy entered for a currency the ECB has none for (e.g. KWD). */
export type FxSource = "identity" | "stripe" | "ecb" | "manual";

export interface FxQuote {
  /** Units of `to` per one unit of `from` (major units). */
  rate: number;
  source: FxSource;
  /** The day the rate is for (ECB publication day; the transaction day for Stripe / identity). */
  rateDate: string;
}

/**
 * Currencies pegged to the US dollar that the ECB does not publish (units per 1 USD). Their
 * ECB-derived rate is the ECB USD rate times the peg. KWD floats against a basket: no rate.
 */
export const USD_PEGS: Readonly<Record<string, number>> = {
  AED: 3.6725,
  SAR: 3.75,
  QAR: 3.64,
  BHD: 0.376,
  OMR: 0.3845,
  JOD: 0.709,
};

/** An ECB daily file: the day and units of each currency per 1 EUR (EUR itself = 1). */
export interface EcbDaily {
  date: string;
  perEur: Record<string, number>;
}

/**
 * Parse an ECB reference-rate file: the daily one, or a history (`eurofxref-hist-90d.xml`,
 * `eurofxref-hist.xml`) with one dated Cube per publication day. Days without rates are dropped.
 */
export function parseEcbHistory(xml: string): EcbDaily[] {
  const out: EcbDaily[] = [];
  const days = [...xml.matchAll(/<Cube\s+time=['"](\d{4}-\d{2}-\d{2})['"]/g)];
  days.forEach((d, i) => {
    const body = xml.slice(d.index!, days[i + 1]?.index ?? xml.length);
    const perEur: Record<string, number> = { EUR: 1 };
    let n = 0;
    for (const m of body.matchAll(
      /<Cube\s+currency=['"]([A-Z]{3})['"]\s+rate=['"]([0-9.]+)['"]/g,
    )) {
      const rate = Number(m[2]);
      if (Number.isFinite(rate) && rate > 0) {
        perEur[m[1]!] = rate;
        n++;
      }
    }
    if (n) out.push({ date: d[1]!, perEur });
  });
  return out;
}

/** Parse `eurofxref-daily.xml` (the newest day of a history). Null when no day has rates. */
export function parseEcbDaily(xml: string): EcbDaily | null {
  const days = parseEcbHistory(xml);
  return days.reduce<EcbDaily | null>((a, d) => (!a || d.date > a.date ? d : a), null);
}

/** Units per 1 EUR, through the USD peg for a pegged currency the ECB does not publish. */
function perEurOf(perEur: Record<string, number>, c: string): number | null {
  if (perEur[c]) return perEur[c]!;
  const peg = USD_PEGS[c];
  return peg && perEur.USD ? perEur.USD * peg : null;
}

/** The ECB cross rate `from → to`, or null when either side has no reference rate. */
export function ecbCrossRate(
  perEur: Record<string, number>,
  from: string,
  to: string,
): number | null {
  if (from === to) return 1;
  const f = perEurOf(perEur, from);
  const t = perEurOf(perEur, to);
  return f && t ? t / f : null;
}

/** Convert integer minor units at a major-unit rate, rounding half away from zero. */
export function convertMinor(amountMinor: number, from: string, to: string, rate: number): number {
  const scaled = amountMinor * rate * 10 ** (currencyExponent(to) - currencyExponent(from));
  return Math.sign(scaled) * Math.round(Math.abs(scaled));
}

/**
 * Pick the rate for one money movement. Same currency → identity. A card payment settled by
 * Stripe straight into the reporting currency → Stripe's rate. Anything else → the ECB rate;
 * when the ECB has none (e.g. KWD) the academy's own entered rate; else null (the movement stays
 * unconverted until a backfill finds one).
 */
export function chooseFxQuote(input: {
  from: string;
  to: string;
  day: string;
  stripe?: { settlementCurrency: string; exchangeRate: number | null } | null;
  ecb?: EcbDaily | null;
  /** The academy's entered rate `from → to` in effect that day (major units). */
  manual?: { rate: number; rateDate: string } | null;
}): FxQuote | null {
  const { from, to, day, stripe, ecb, manual } = input;
  if (from === to) return { rate: 1, source: "identity", rateDate: day };
  if (stripe && stripe.settlementCurrency === to && stripe.exchangeRate && stripe.exchangeRate > 0)
    return { rate: stripe.exchangeRate, source: "stripe", rateDate: day };
  const rate = ecb ? ecbCrossRate(ecb.perEur, from, to) : null;
  if (rate && ecb) return { rate, source: "ecb", rateDate: ecb.date };
  return manual && Number.isFinite(manual.rate) && manual.rate > 0
    ? { rate: manual.rate, source: "manual", rateDate: manual.rateDate }
    : null;
}
