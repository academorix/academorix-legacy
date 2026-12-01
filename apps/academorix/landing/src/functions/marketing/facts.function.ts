import { stegaClean } from "next-sanity";

import {
  LOCALES,
  LOCALE_META,
  localePath,
  type Locale,
} from "@/src/functions/i18n/locale.function";
import { priceText } from "@/src/constants/marketing/prices/money.constant";

import {
  getAll,
  getPage,
  getSiteSettings,
  hiddenPaths,
  isHiddenPath,
  pathOf,
  type AnyDoc,
  type FactsSection,
  type LinkGridSection,
  type PlatformGroupSection,
  type PriceTable,
  type PricingPlansSection,
} from "#constants/marketing/content/index";
import type { FactLink, SiteFacts } from "./llms.function";
import { SITE_NAME, SITE_URL, absoluteUrl } from "./site.function";

/**
 * The site's facts in one locale (GEO audit L11, L14), for `/llms.txt` and `/about/facts`.
 * Everything is read through the content loader — the same documents the pages render — so the
 * facts cannot drift from the site and nothing is stated here that the site does not say:
 *
 *   what it is        siteSettings (description, seoDefaults)
 *   at a glance       the home page's facts section
 *   who it is for     the solution documents (roles and organisations)
 *   what it does      the platform overview's description and its capability cards (/product)
 *   plans and prices  the pricing page's plans section (prices per currency, limits, trial)
 *   countries         the pricing page's regions
 *   languages         the site's locales
 *   company, contact  siteSettings (footer legal notice, contact email)
 *   legal             the legal documents, each summed up by its card on the /legal hub (a
 *                     document's own summary stays on its page; ACA-2113, ACA-2547)
 */
export async function getSiteFacts(locale: Locale): Promise<SiteFacts> {
  const [settings, home, platform, pricing, solutions, sports, resources, legal, pages, legalHub] =
    await Promise.all([
      getSiteSettings(locale),
      getPage("page", "home", locale),
      getPage("page", "product", locale),
      getPage("page", "pricing", locale),
      getAll("solution", locale),
      getAll("sport", locale),
      getAll("resource", locale),
      getAll("legal", locale),
      getAll("page", locale),
      getPage("page", "legal", locale),
    ]);
  const clean = (s: string | undefined) => stegaClean(s ?? "").trim();
  const url = (path: string) => absoluteUrl(localePath(path, locale));
  const hidden = hiddenPaths(settings);
  const visible = (d: AnyDoc) => !d.seo.noIndex && !isHiddenPath(pathOf(d), hidden);
  const docLink = (d: AnyDoc, summary?: string): FactLink => ({
    title: clean(d.title),
    summary: clean(summary ?? d.seo.description),
    url: url(pathOf(d)),
  });

  // The /legal hub's card for a legal document (its href ends with the document's path).
  const legalCards = (legalHub?.sections ?? [])
    .filter((s): s is LinkGridSection => s._type === "linkGrid")
    .flatMap((s) => s.items);
  const legalCard = (d: AnyDoc) =>
    clean(legalCards.find((c) => stegaClean(c.href).endsWith(pathOf(d)))?.body);

  const plansSection = pricing?.sections.find(
    (s): s is PricingPlansSection => s._type === "pricingPlans",
  );
  const regions = plansSection?.regions ?? [];
  const priced = (table: PriceTable) =>
    regions.flatMap((r) => {
      const minor = table[r.currency];
      return minor === undefined ? [] : [priceText(minor, r.currency)];
    });
  const trial = plansSection?.trialBand;
  const glance = home?.sections.find((s): s is FactsSection => s._type === "facts");

  return {
    name: SITE_NAME,
    url: SITE_URL,
    tagline: clean(settings.seoDefaults.organizationDescription),
    summary: clean(settings.seoDefaults.softwareDescription),
    description: clean(settings.description),
    glance: (glance?.items ?? []).map((i) => ({ value: clean(i.value), label: clean(i.label) })),
    audiences: solutions.filter(visible).map((d) => docLink(d, d.summary)),
    featuresSummary: clean(platform?.seo.description),
    featureAreas: (platform?.sections ?? [])
      .filter((s): s is PlatformGroupSection => s._type === "platformGroup")
      .flatMap((s) => [...s.cards, ...(s.wide ? [s.wide] : [])])
      .flatMap((c) => {
        const title = clean(c.title);
        if (!title || !c.href) return [];
        return [{ title, summary: clean(c.body), url: url(c.href) }];
      })
      .filter((link, i, all) => all.findIndex((l) => l.title === link.title) === i),
    sports: sports.filter(visible).map((d) => docLink(d, d.summary)),
    plans: (plansSection?.plans ?? []).map((p) => {
      const table = p.monthly ?? p.fromPrice ?? null;
      return {
        name: clean(p.name),
        forWho: clean(p.forWho),
        limits: clean(p.limits),
        prices: table ? priced(table) : [],
        from: !p.monthly && !!p.fromPrice,
      };
    }),
    trial: trial ? `${clean(trial.title)} ${clean(trial.body)}` : undefined,
    pricingNotes: (plansSection?.assurances ?? []).map(clean).filter(Boolean),
    pricingUrl: url(pricing ? pathOf(pricing) : "/pricing"),
    regions: regions.map((r) => ({ region: clean(r.region), currency: r.currency })),
    languages: LOCALES.map((l) => LOCALE_META[l].label),
    company: clean(settings.footer.legalNotice),
    contactEmail: settings.contact.email,
    pages: pages.filter((d) => visible(d) && pathOf(d) !== "/").map((d) => docLink(d)),
    resources: resources.filter(visible).map((d) => docLink(d, d.summary)),
    legal: legal.filter(visible).map((d) => docLink(d, legalCard(d))),
  };
}
