import type { Locale } from "@/src/functions/i18n/locale.function";
import { getAll, getSiteSettings, type AnyDoc } from "@/src/constants/marketing/content";

import { SectionRenderer } from "./sections/registry";
import type { SiteContext } from "./sections/types";
import { getPlanSummaries } from "./util/pricing-data";

/** Loads what sections share (site copy, plan summaries, sport names) for one page, on the server. */
export async function siteContext(doc: AnyDoc, locale: Locale): Promise<SiteContext> {
  // The pricing teaser shows the plans; the demo form names the plan a visitor came from.
  const needsPlans = doc.sections.some(
    (s) => s._type === "pricingTeaser" || s._type === "demoBooking",
  );
  const [settings, pricing, sports] = await Promise.all([
    getSiteSettings(locale),
    needsPlans
      ? getPlanSummaries(locale)
      : Promise.resolve({ plans: [], trialBand: null, priceNote: null }),
    getAll("sport", locale),
  ]);
  return {
    locale,
    settings,
    plans: pricing.plans,
    trialBand: pricing.trialBand,
    priceNote: pricing.priceNote,
    sportNames: Object.fromEntries(sports.map((s) => [s.slug, s.title])),
  };
}

/** Renders a content document through the page builder. */
export async function DocPage({ doc, locale }: { doc: AnyDoc; locale: Locale }) {
  const site = await siteContext(doc, locale);
  return <SectionRenderer doc={doc} sections={doc.sections} site={site} />;
}
