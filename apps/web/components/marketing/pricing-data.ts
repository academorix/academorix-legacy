import { money } from "@academorix/domain";

import type { Locale } from "@/lib/i18n/locale";
import { getPage, type PricingPlansSection } from "@/lib/marketing/content";

import type { PlanSummary } from "./sections/types";

/**
 * Plan summaries for places outside the pricing page (the home and core `pricingTeaser`
 * sections), read from the pricing document through the loader — so a price edited in the
 * Studio updates every teaser. Amounts are in the default (first) region's currency, as integer
 * minor units; display with `formatMoney`.
 */
export async function getPlanSummaries(locale: Locale): Promise<PlanSummary[]> {
  const pricing = await getPage("page", "pricing", locale);
  const plans = pricing?.sections.find((s): s is PricingPlansSection => s._type === "pricingPlans");
  if (!plans) return [];
  const currency = plans.regions[0]?.currency ?? "AED";
  return plans.plans.map((p) => ({
    id: p.id,
    name: p.name,
    forWho: p.forWho,
    monthly: p.monthly ? money(p.monthly[currency], currency) : null,
    limits: p.limits,
    featured: p.featured,
  }));
}
