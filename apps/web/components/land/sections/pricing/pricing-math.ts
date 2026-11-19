/**
 * Integer-minor-unit price maths for the pricing page, and lookups across its sections. No floats
 * touch money: every amount is an integer and every multiplication is by a whole count.
 */
import { money, type Money } from "@academorix/domain";

import { formatFeeBps } from "../../../../lib/marketing/prices/percent";

import type {
  AnyDoc,
  PriceTable,
  PricingCurrency,
  PricingPlan,
  PricingPlansSection,
} from "@/lib/marketing/content";

export type Billing = "monthly" | "annual";

/** The amount in `currency`; a table without it (an older Studio entry) shows the USD amount. */
export function priceIn(table: PriceTable, currency: PricingCurrency): Money {
  const amount = table[currency];
  return amount === undefined ? money(table.USD, "USD") : money(amount, currency);
}

/** Months saved by yearly billing, e.g. 2 when ten months are charged for twelve. */
export function monthsSaved(annualMonthsCharged: number) {
  return Math.max(0, 12 - annualMonthsCharged);
}

/**
 * What a plan costs per month under a billing period. Yearly uses the plan's authored per-month
 * yearly price (the year is twelve of them); the saving is against twelve monthly payments.
 * `null` = no self-serve price for that period.
 */
export function billed(plan: PricingPlan, billing: Billing, currency: PricingCurrency) {
  if (!plan.monthly) return null;
  const monthly = priceIn(plan.monthly, currency);
  if (billing === "monthly" || !plan.yearly) {
    return { perMonth: monthly, year: null, saving: null };
  }
  const perMonth = priceIn(plan.yearly, currency);
  return {
    perMonth,
    year: money(perMonth.amountMinor * 12, perMonth.currency),
    saving: money((monthly.amountMinor - perMonth.amountMinor) * 12, perMonth.currency),
  };
}

/** A basis-point fee as a percentage with at least one decimal: 75 → "0.75%", 100 → "1.0%". */
export function formatFee(bps: number, locale = "en") {
  return formatFeeBps(bps, { atLeastOneDecimal: true, locale });
}

export interface Quote {
  plan: PricingPlan;
  /** Plan price per month under the chosen billing. */
  planPrice: Money;
  extraAthletes: number;
  /** Price per extra athlete per month (overage is always monthly). */
  extraAthletePrice: Money | null;
  total: Money;
}

/**
 * The cheapest self-serve plan that fits `athletes` and `branches`: plan price plus extra athletes
 * above its allowance and the 5 % tolerance at its overage price. A plan without overage fits only up to its allowance
 * (Free: ≤ 5 athletes, 1 branch); a plan fits only up to its branch limit, so more branches than
 * any self-serve plan allows returns `null` (Enterprise).
 */
export function quote(
  plans: readonly PricingPlan[],
  athletes: number,
  branches: number,
  billing: Billing,
  currency: PricingCurrency,
): Quote | null {
  let best: Quote | null = null;
  for (const plan of plans) {
    const price = billed(plan, billing, currency);
    if (!price) continue;
    if (plan.maxBranches !== null && branches > plan.maxBranches) continue;
    // Athletes up to 5 % over the plan are free (D1–D29: cap × 1.05, rounded down).
    const extraAthletes =
      plan.includedAthletes === null
        ? 0
        : Math.max(0, athletes - Math.floor((plan.includedAthletes * 105) / 100));
    const extraAthletePrice = plan.overage ? priceIn(plan.overage, currency) : null;
    if (extraAthletes > 0 && !extraAthletePrice) continue;
    // A partly authored Studio table can fall back to USD for one of the two; never add across currencies.
    if (extraAthletes > 0 && extraAthletePrice?.currency !== price.perMonth.currency) continue;
    const total = money(
      price.perMonth.amountMinor + extraAthletes * (extraAthletePrice?.amountMinor ?? 0),
      price.perMonth.currency,
    );
    if (!best || total.amountMinor < best.total.amountMinor) {
      best = { plan, planPrice: price.perMonth, extraAthletes, extraAthletePrice, total };
    }
  }
  return best;
}

/** The page's plans section (source of plans and regions for the other pricing sections). */
export function plansSectionOf(doc: AnyDoc): PricingPlansSection | undefined {
  return doc.sections.find((s): s is PricingPlansSection => s._type === "pricingPlans");
}

/** What the field holds while typing: a whole number in [min, max] on the step, else null (wait for commit). */
export function typedCount(text: string, min: number, max: number, step: number): number | null {
  if (!/^\d+$/.test(text.trim())) return null;
  const n = Number(text);
  if (!Number.isSafeInteger(n) || n < min || n > max || (n - min) % step !== 0) return null;
  return n;
}
