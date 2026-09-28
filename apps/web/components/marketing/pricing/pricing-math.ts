/**
 * Integer-minor-unit price maths for the pricing page, and lookups across its sections. No floats touch money: every amount is an integer and every
 * division is an explicit integer rounding.
 */
import { money, type Money } from "@academorix/domain";

import type {
  AnyDoc,
  PriceTable,
  PricingAddOn,
  PricingAddOnsSection,
  PricingCurrency,
  PricingPlansSection,
} from "@/lib/marketing/content";

export type Billing = "monthly" | "annual";

export function priceIn(table: PriceTable, currency: PricingCurrency): Money {
  return money(table[currency], currency);
}

/** Months saved by annual billing, e.g. 2 when ten months are charged for twelve. */
export function monthsSaved(annualMonthsCharged: number) {
  return Math.max(0, 12 - annualMonthsCharged);
}

/**
 * What a monthly list price costs under a billing period. Annual: `monthly × charged` for the
 * year, shown per month by integer division (the remainder stays on the annual total).
 */
export function billed(monthly: Money, billing: Billing, annualMonthsCharged: number) {
  if (billing === "monthly") return { perMonth: monthly, year: null, saving: null };
  const year = monthly.amountMinor * annualMonthsCharged;
  return {
    perMonth: money(Math.floor(year / 12), monthly.currency),
    year: money(year, monthly.currency),
    saving: money(monthly.amountMinor * 12 - year, monthly.currency),
  };
}

/** The page's plans section (source of plans and regions for the other pricing sections). */
export function plansSectionOf(doc: AnyDoc): PricingPlansSection | undefined {
  return doc.sections.find((s): s is PricingPlansSection => s._type === "pricingPlans");
}

export function addOnOf(doc: AnyDoc, id: string): PricingAddOn | undefined {
  return doc.sections
    .filter((s): s is PricingAddOnsSection => s._type === "pricingAddOns")
    .flatMap((s) => s.items)
    .find((a) => a.id === id);
}
