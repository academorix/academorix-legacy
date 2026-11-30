import type { Locale } from "@/src/functions/i18n/locale.function";
import {
  getPage,
  type TrialBand,
  type PricingPlansSection,
} from "@/src/constants/marketing/content";

import type { PlanSummary } from "../sections/types";

/**
 * Plan summaries for places outside the pricing page (the home and core `pricingTeaser`
 * sections), read from the pricing document through the loader — so a price edited in the
 * Studio updates every teaser. Amounts are per-currency tables in integer minor units; the
 * teaser shows the visitor's display currency (`preferences/plan-price`).
 */
export async function getPlanSummaries(
  locale: Locale,
): Promise<{ plans: PlanSummary[]; trialBand: TrialBand | null; priceNote: string | null }> {
  const pricing = await getPage("page", "pricing", locale);
  const plans = pricing?.sections.find((s): s is PricingPlansSection => s._type === "pricingPlans");
  if (!plans) return { plans: [], trialBand: null, priceNote: null };
  const summaries = plans.plans.map((p) => ({
    id: p.id,
    name: p.name,
    forWho: p.forWho,
    monthly: p.monthly ?? null,
    fromPrice: p.fromPrice ?? null,
    limits: p.limits,
    featured: p.featured,
    cta: p.cta,
  }));
  // The pricing page's footnote ("VAT is not currently charged …") goes wherever prices show.
  return { plans: summaries, trialBand: plans.trialBand ?? null, priceNote: plans.note ?? null };
}
