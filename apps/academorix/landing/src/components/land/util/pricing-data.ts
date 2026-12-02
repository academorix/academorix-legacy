import { ACADEMY_PLANS, type AcademyPlanId } from "@/src/functions/marketing/plan-facts.function";

import type { Locale } from "@/src/functions/i18n/locale.function";
import {
  getPage,
  type PriceTable,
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
  // The pricing page's footnote ("Prices exclude VAT; VAT is added where the law requires it …") goes wherever prices show.
  return { plans: summaries, trialBand: plans.trialBand ?? null, priceNote: plans.note ?? null };
}

/**
 * A plan's monthly price table as the plan cards print it: the pricing document's amounts per
 * currency, with the AED amount from the price book (`@academorix/domain`). ONE table for every
 * price of a plan on a page, so the home cards and the announcement bar cannot disagree (ACA-2364).
 * Null for a plan priced with the academy and no "from" price.
 */
export function cardPriceTable(
  priced: PlanSummary | undefined,
  id: AcademyPlanId,
): PriceTable | null {
  const listed = priced?.monthly ?? priced?.fromPrice ?? null;
  return listed ? { ...listed, AED: ACADEMY_PLANS[id].monthlyPriceMinor } : null;
}

/**
 * `cardPriceTable` for one plan, read from the English pricing document (the one the price book is
 * written into; a translated copy can lag behind a price change), as the home's cards read it.
 */
export async function planCardPriceTable(id: AcademyPlanId): Promise<PriceTable | null> {
  const { plans } = await getPlanSummaries("en");
  return cardPriceTable(
    plans.find((p) => p.id === id),
    id,
  );
}
