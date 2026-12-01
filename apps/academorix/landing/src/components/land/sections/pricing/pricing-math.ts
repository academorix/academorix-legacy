/**
 * Integer-minor-unit price maths for the pricing page, and lookups across its sections. No floats
 * touch money: every amount is an integer and every multiplication is by a whole count.
 */
import { money, type Money } from "@academorix/domain";

import { formatFeeBps } from "../../../../constants/marketing/prices/percent.constant";

import type {
  AnyDoc,
  PriceTable,
  PricingCurrency,
  PricingPlan,
  PricingPlansSection,
} from "@/src/constants/marketing/content";

export type Billing = "monthly" | "annual";

/**
 * The amount in `currency`. A table without it (a market the price book does not author yet) shows
 * the AED amount, the book's own currency, with its code: never a converted figure or another
 * currency's digits under this one's label (ACA-2366, CTO 26 Nov). USD only when AED is missing too.
 */
export function priceIn(table: PriceTable, currency: PricingCurrency): Money {
  for (const c of [currency, "AED", "USD"] as const) {
    const amount = table[c];
    if (amount !== undefined && amount !== null) return money(amount, c);
  }
  return money(table.USD, "USD");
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

/** A basis-point fee as a percentage, the one fee wording (ACA-1376): 75 → "0.75%", 100 → "1%". */
export function formatFee(bps: number, locale = "en") {
  return formatFeeBps(bps, { locale });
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
    // A partly authored table can fall back to AED for one of the two; never add across currencies.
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
