import { money, type Money } from "@academorix/domain";

import { PRICING_PAGES } from "@/lib/marketing/content/docs/pricing";
import type { PricingPlansSection } from "@/lib/marketing/content";

/**
 * Plan summaries for places outside the pricing page (the home and core `pricingTeaser`
 * sections). Derived from the pricing document — the one place prices are authored — in the
 * default region's currency. Amounts are integer minor units, displayed with `formatMoney`.
 */
export interface Plan {
  id: string;
  name: string;
  forWho: string;
  /** Per month, billed monthly, in the default currency. `null` = priced with the academy. */
  monthly: Money | null;
  limits: string;
  features: readonly string[];
  cta: { label: string; href: string };
  featured?: boolean;
}

const plansSection = PRICING_PAGES.flatMap((d) => d.sections).find(
  (s): s is PricingPlansSection => s._type === "pricingPlans",
);

/** The default (first) region's currency — AED today. */
export const CURRENCY = plansSection?.regions[0]?.currency ?? "AED";

/** Annual billing charges this many months for twelve. */
export const ANNUAL_MONTHS_CHARGED = plansSection?.annualMonthsCharged ?? 12;

export const PLANS: readonly Plan[] = (plansSection?.plans ?? []).map((p) => ({
  id: p.id,
  name: p.name,
  forWho: p.forWho,
  monthly: p.monthly ? money(p.monthly[CURRENCY], CURRENCY) : null,
  limits: p.limits,
  features: p.features,
  cta: p.cta,
  featured: p.featured,
}));
