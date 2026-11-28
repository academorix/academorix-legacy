import {
  ACADEMY_PLANS,
  CATALOGUE_CURRENCIES,
  METERS,
  PLAN_CATALOGUE,
  isAcademyPlanId,
  rateMonth,
  type CatalogueCurrency,
  type MeterKey,
} from "@academorix/domain";

/*
 * Billing and usage, the metered side (R1-73, ACA-840): one usage ledger view for the month — what
 * each metered allowance of the plan holds, what the academy used of it, and what the use past it
 * comes to at the plan's usage prices, rated by the catalogue's own rater (`rateMonth` in
 * @academorix/domain, the one the usage ledger and Ops run), never worked out by a client.
 *
 * First slice: managed SMS and WhatsApp sends (the counts `platform/notifications` meters against
 * the allowance; never-metered safety, check-in and security sends are listed apart and never
 * rated). An academy's own (BYO) sender is never counted. The send counts carry no country, so they
 * are rated at the UAE meter (`sms.segments.ae`, `whatsapp.utility.ae`): an estimate, labelled so.
 * AI credits past the allowance draw from top-up packs (the AI card shows them), never overage.
 *
 * Null (nothing to show) without a plan record, outside an active plan (a trial holds messages and
 * bills nothing), on Enterprise (the contract prices usage) and in a currency the catalogue has no
 * prices in. Pure: the endpoint (`usage-ledger-api.ts`) calls it with the counts it read.
 */

export type UsageMeterKey = "sms" | "whatsapp";

/** The catalogue meter each ledger line is rated at (see the note on country above). */
export const RATED_AT: Readonly<Record<UsageMeterKey, MeterKey>> = {
  sms: "sms.segments.ae",
  whatsapp: "whatsapp.utility.ae",
};

export interface UsageMeterCounts {
  /** Sends this month that count toward the allowance. */
  used: number;
  /** Sends this month on the never-metered list (sent, never counted or rated). */
  notCounted: number;
}

export interface UsageLedgerLineWire {
  key: UsageMeterKey;
  /** Counted sends this month; null when the server could not read them. */
  used: number | null;
  /** Never-metered sends this month; null when not read. */
  notCounted: number | null;
  /** The plan's monthly allowance on this meter. */
  included: number;
  /** Sends past the allowance (0 when inside it or not read). */
  over: number;
  /** The usage price of one unit past the allowance, integer minor units. */
  perUnitMinor: number;
  /** What `over` comes to, integer minor units (0 when nothing is past the allowance). */
  amountMinor: number;
}

export interface UsageLedgerWire {
  currency: string;
  /** The calendar month (UTC) the ledger covers, `YYYY-MM`. */
  month: string;
  lines: UsageLedgerLineWire[];
  /** Sum of the lines' `amountMinor`. */
  totalMinor: number;
}

export type UsageCounts = Readonly<Record<UsageMeterKey, UsageMeterCounts | null>>;

const KEYS: readonly UsageMeterKey[] = ["sms", "whatsapp"];

const isCatalogueCurrency = (c: string): c is CatalogueCurrency =>
  (CATALOGUE_CURRENCIES as readonly string[]).includes(c);

/** `YYYY-MM` of `now` in UTC, the month the managed counts cover. */
export const ledgerMonth = (now: Date): string => now.toISOString().slice(0, 7);

export function usageLedger(
  plan: string | null,
  status: string | null,
  counts: UsageCounts,
  currency: string,
  now: Date = new Date(),
): UsageLedgerWire | null {
  if (!plan || !isAcademyPlanId(plan) || status !== "active") return null;
  if (ACADEMY_PLANS[plan].priceFrom || !isCatalogueCurrency(currency)) return null;
  const allowances = PLAN_CATALOGUE[plan].allowances;
  const meters: Partial<Record<MeterKey, number>> = {};
  for (const k of KEYS) {
    const c = counts[k];
    if (c && c.used > 0) meters[RATED_AT[k]] = c.used;
  }
  // The one rater: capacity is left at zero so only the meter lines come back.
  const bill = rateMonth(
    plan,
    { athletesPeak: 0, academies: 0, branches: 0, staffLogins: 0, addOns: [], meters },
    currency,
  );
  const amountOf = (k: UsageMeterKey) =>
    bill.lines.find((l) => l.key === `meter:${RATED_AT[k]}`)?.amountMinor ?? 0;
  const lines = KEYS.map((k): UsageLedgerLineWire => {
    const c = counts[k];
    const included = allowances[k];
    const price = METERS[RATED_AT[k]].overage;
    return {
      key: k,
      used: c ? c.used : null,
      notCounted: c ? c.notCounted : null,
      included,
      over: c ? Math.max(0, c.used - included) : 0,
      perUnitMinor: price ? price[currency] : 0,
      amountMinor: amountOf(k),
    };
  });
  return {
    currency,
    month: ledgerMonth(now),
    lines,
    totalMinor: lines.reduce((s, l) => s + l.amountMinor, 0),
  };
}
