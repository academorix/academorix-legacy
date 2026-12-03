/**
 * `/compare` and `/compare/<slug>` (ACA-3094, CTO option B for ACA-2795): Academorix beside another
 * product, one table of topics. Built like the facts page (`facts-route.tsx`): no Sanity document;
 * the cells come from `getComparePage` (the shared Academorix column, read from development's
 * landing truth and settled claims, and the competitor's cited facts) and the connecting words from
 * the compare copy table (English and Arabic; any other language reads the English).
 *
 * Unpublished pages (all of them today, `COMPARE_PUBLISHED`) answer 404 except in a draft-mode
 * preview, where they render `noindex`. A competitor cell with no cited source shows the
 * placeholder words, so a preview makes every gap visible to the legal re-read.
 */
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import {
  PRERENDERED_LOCALES,
  intlTag,
  isLocale,
  localePath,
  type Locale,
} from "@/src/functions/i18n/locale.function";
import { getSiteSettings } from "@/src/constants/marketing/content";
import type { OurCell } from "@/src/constants/marketing/content/compare-column.constant";
import {
  COMPARE_PATH,
  COMPARE_OWN_COPY_LOCALES,
  COMPARE_PUBLISHED,
  COMPETITOR_IDS,
  compareCopy,
  comparePath,
  competitorBySlug,
  hasOwnCompareCopy,
  publishedCompetitors,
  type CompetitorCell,
  type CompetitorId,
} from "@/src/constants/marketing/content/compare-pages.constant";
import type { CompareCopy } from "@/src/constants/marketing/content/compare-words.constant";
import { legalLangAttrs } from "@/src/constants/marketing/content/legal-text.constant";
import { fill } from "@/src/constants/marketing/copy.constant";
import {
  getComparePage,
  hubCompetitors,
  isCompareVisible,
  isPreview,
} from "@/src/functions/marketing/compare-pages.function";
import { breadcrumbLd } from "@/src/functions/marketing/ld.function";
import { renderOgCard, OG_CONTENT_TYPE, OG_SIZE } from "@/src/functions/marketing/og";
import { defineShareMeta } from "@/src/functions/marketing/share-meta.function";
import { INDEXABLE, SITE_NAME, absoluteUrl } from "@/src/functions/marketing/site.function";

import { Bars, More, Slab, Title } from "@/src/components/land/kit/base";

import { JsonLd } from "../util/json-ld";

type HubParams = { params: Promise<{ locale: string }> };
type PageParams = { params: Promise<{ locale: string; slug: string }> };

/** The languages a published page is indexed in: those with their own copy. */
const INDEXED: readonly Locale[] = COMPARE_OWN_COPY_LOCALES;

/** `robots` for a compare address: never indexed while unpublished or in a borrowed language. */
function robotsFor(published: boolean, locale: Locale): Metadata["robots"] {
  if (!INDEXABLE) return { index: false, follow: false };
  if (!published || !hasOwnCompareCopy(locale)) return { index: false, follow: true };
  return undefined;
}

/** "A, B and C" in the page's language. */
const listOf = (items: readonly string[], locale: Locale): string =>
  new Intl.ListFormat(intlTag(locale), { style: "long", type: "conjunction" }).format(items);

/** A source's date (`YYYY-MM-DD`) in the page's language, Latin digits. */
const dayOf = (iso: string, locale: Locale): string =>
  new Intl.DateTimeFormat(intlTag(locale), { dateStyle: "long", timeZone: "UTC" }).format(
    new Date(`${iso}T00:00:00Z`),
  );

/** The page's opening: the one h1 and its paragraph. */
function Hero({ id, title, lede }: { id: string; title: string; lede: string }) {
  return (
    <section aria-labelledby={id} className="ld-hero">
      <Slab tone="soft" />
      <div className="ld-wrap">
        <Bars className="abs end-(--ld-gutter) top-(--ld-sec) max-[899px]:hidden" size="lg" />
        <div className="flex max-w-3xl flex-col items-start gap-6">
          <Title as="h1" id={id} size="display">
            {title}
          </Title>
          <p className="ld-lead text-muted">{lede}</p>
        </div>
      </div>
    </section>
  );
}

/** An Academorix cell: the column's words; the approved English of a legal text is marked so. */
function OurTd({ cell, locale }: { cell: OurCell; locale: Locale }) {
  const legal = cell.legalEnglish ? legalLangAttrs(locale) : {};
  return (
    <td data-status={cell.status ?? "text"} {...legal}>
      {cell.text}
    </td>
  );
}

/** A competitor cell: the cited fact with its source and date, or the placeholder words. */
function TheirTd({
  cell,
  copy,
  locale,
}: {
  cell: CompetitorCell;
  copy: CompareCopy;
  locale: Locale;
}) {
  if (cell.kind === "placeholder") {
    return (
      <td className="text-muted" data-placeholder="">
        {copy.placeholder}
      </td>
    );
  }
  const { fact } = cell;
  // A competitor fact is written in English (as read on its public page).
  const english = locale === "en" ? {} : ({ lang: "en", dir: "ltr" } as const);
  return (
    <td>
      <span className="flex flex-col items-start gap-1">
        <span {...english}>{fact.text}</span>
        <span className="ld-small text-muted">
          <More href={fact.source.url}>{copy.source}</More>{" "}
          {fill(copy.checkedOn, { date: dayOf(fact.source.checkedOn, locale) })}
        </span>
      </span>
    </td>
  );
}

/** Route exports for `/compare`: the hub, listing the published pages. */
export function compareHubRoute() {
  return {
    async generateMetadata({ params }: HubParams): Promise<Metadata> {
      const { locale } = await params;
      if (!isLocale(locale)) notFound();
      const copy = compareCopy(locale);
      const names = (await hubCompetitors()).map((c) => c.name);
      const published = publishedCompetitors().length > 0;
      return {
        title: copy.hubTitle,
        ...defineShareMeta({
          path: COMPARE_PATH,
          locale,
          title: copy.hubTitle,
          description: names.length
            ? fill(copy.hubDescription, { list: listOf(names, locale) })
            : copy.hubLede,
          alternates: published && hasOwnCompareCopy(locale),
          alternateLocales: INDEXED,
        }),
        robots: robotsFor(published, locale),
      };
    },

    async Page({ params }: HubParams) {
      const { locale } = await params;
      if (!isLocale(locale)) notFound();
      const competitors = await hubCompetitors();
      if (!competitors.length) notFound();
      const copy = compareCopy(locale);
      return (
        <>
          <Hero id="compare-title" lede={copy.hubLede} title={copy.hubTitle} />
          <div className="ld-sec tight flush-top">
            <nav aria-labelledby="compare-title" className="ld-narrow">
              <ul className="flex flex-col gap-3 border-t border-separator pt-8">
                {competitors.map((c) => (
                  <li key={c.id}>
                    <More href={localePath(comparePath(c.id), locale)}>
                      {fill(copy.pageTitle, { name: c.name })}
                    </More>
                  </li>
                ))}
              </ul>
            </nav>
          </div>
        </>
      );
    },
  };
}

/** Route exports for `/compare/[slug]`: Academorix beside one other product. */
export function compareRoute() {
  return {
    generateStaticParams: () => COMPETITOR_IDS.map((id) => ({ slug: comparePathSlug(id) })),

    async generateMetadata({ params }: PageParams): Promise<Metadata> {
      const { locale, slug } = await params;
      if (!isLocale(locale)) notFound();
      const competitor = competitorBySlug(slug);
      if (!competitor) notFound();
      const copy = compareCopy(locale);
      const published = COMPARE_PUBLISHED[competitor.id];
      const title = fill(copy.pageTitle, { name: competitor.name });
      return {
        title,
        ...defineShareMeta({
          path: comparePath(competitor.id),
          locale,
          title,
          description: fill(copy.pageDescription, { name: competitor.name }),
          alternates: published && hasOwnCompareCopy(locale),
          alternateLocales: INDEXED,
        }),
        robots: robotsFor(published, locale),
      };
    },

    async Page({ params }: PageParams) {
      const { locale, slug } = await params;
      if (!isLocale(locale)) notFound();
      const competitor = competitorBySlug(slug);
      if (!competitor || !(await isCompareVisible(competitor.id))) notFound();
      const { copy, rows } = await getComparePage(competitor.id, locale);
      const name = competitor.name;
      const title = fill(copy.pageTitle, { name });
      const crumb = (label: string, path: string) => ({
        name: label,
        url: absoluteUrl(localePath(path, locale)),
      });
      return (
        <>
          <Hero id="compare-title" lede={fill(copy.pageLede, { name })} title={title} />
          <div className="ld-sec tight flush-top">
            <div className="ld-wrap flex flex-col gap-8">
              {/* a keyboard stop with a name, so the sideways scroll on a phone is reachable (ACA-2264) */}
              <div
                aria-labelledby="compare-caption"
                className="ld-scroll-x ld-scroll-cue overflow-x-auto rounded-(--radius-lg) bg-surface shadow-(--surface-shadow)"
                role="region"
                tabIndex={0}
              >
                <table className="ld-compare min-w-[720px] [&_td]:text-start [&_td]:align-top [&_th]:text-start [&_th]:align-top">
                  <caption className="sr-only" id="compare-caption">
                    {fill(copy.caption, { name })}
                  </caption>
                  <thead>
                    <tr>
                      <th className="ld-label! normal-case!" scope="col">
                        {copy.topicHeader}
                      </th>
                      <th className="ld-label! normal-case!" scope="col">
                        {copy.ours}
                      </th>
                      <th className="ld-label! normal-case!" scope="col">
                        {name}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.topic}>
                        <th className="font-semibold!" scope="row">
                          {r.label}
                        </th>
                        <OurTd cell={r.ours} locale={locale} />
                        <TheirTd cell={r.theirs} copy={copy} locale={locale} />
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="ld-small max-w-3xl text-muted">{fill(copy.disclaimer, { name })}</p>
              <div className="flex flex-wrap gap-6">
                <More href={localePath("/contact", locale)}>{copy.contact}</More>
                <More href={localePath("/pricing", locale)}>{copy.seePricing}</More>
              </div>
            </div>
          </div>
          <JsonLd
            data={breadcrumbLd([
              crumb(SITE_NAME, "/"),
              crumb(copy.hubTitle, COMPARE_PATH),
              crumb(title, comparePath(competitor.id)),
            ])}
          />
        </>
      );
    },
  };
}

/** The slug of a competitor's page (the last segment of `comparePath`). */
function comparePathSlug(id: CompetitorId): string {
  return comparePath(id).slice(COMPARE_PATH.length + 1);
}

/** `opengraph-image` exports for the hub: its title, text only. */
export function compareHubOgImage() {
  return {
    alt: SITE_NAME,
    size: OG_SIZE,
    contentType: OG_CONTENT_TYPE,
    generateStaticParams: () => PRERENDERED_LOCALES.map((locale) => ({ locale })),
    async Image({ params }: HubParams) {
      const { locale: raw } = await params;
      const locale = isLocale(raw) ? raw : "en";
      const copy = compareCopy(locale);
      const { siteName } = await getSiteSettings(locale);
      return renderOgCard({
        locale,
        eyebrow: siteName,
        title: copy.hubTitle,
        subtitle: copy.hubLede,
      });
    },
  };
}

/**
 * `opengraph-image` exports for a page: its title, text only. An unpublished page outside a preview
 * draws the hub's card, so its image names no other product.
 */
export function compareOgImage() {
  return {
    alt: SITE_NAME,
    size: OG_SIZE,
    contentType: OG_CONTENT_TYPE,
    generateStaticParams: () => COMPETITOR_IDS.map((id) => ({ slug: comparePathSlug(id) })),
    async Image({ params }: PageParams) {
      const { locale: raw, slug } = await params;
      const locale = isLocale(raw) ? raw : "en";
      const copy = compareCopy(locale);
      const { siteName } = await getSiteSettings(locale);
      const competitor = competitorBySlug(slug);
      const shown =
        competitor !== null && (COMPARE_PUBLISHED[competitor.id] || (await isPreview()));
      return renderOgCard({
        locale,
        eyebrow: siteName,
        title: shown ? fill(copy.pageTitle, { name: competitor.name }) : copy.hubTitle,
        subtitle: shown ? fill(copy.pageDescription, { name: competitor.name }) : copy.hubLede,
      });
    },
  };
}
