/**
 * Where a priced section finds the plans and regions it prices with. On `/pricing` they are the
 * page's own `pricingPlans` section; on `/pricing/add-ons` (no plan cards) they are read from the
 * pricing page document, so both pages quote the same price book. Server only.
 */
import type { Locale } from "@/src/functions/i18n/locale.function";
import { getPage, type AnyDoc, type PricingPlansSection } from "@/src/constants/marketing/content";

import { plansSectionOf } from "./pricing-math";

export async function plansFor(
  doc: AnyDoc,
  locale: Locale,
): Promise<PricingPlansSection | undefined> {
  const own = plansSectionOf(doc);
  if (own) return own;
  const pricing = await getPage("page", "pricing", locale);
  return pricing ? plansSectionOf(pricing) : undefined;
}
