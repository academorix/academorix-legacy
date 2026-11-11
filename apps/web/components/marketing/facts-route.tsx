/**
 * `/about/facts` (GEO audit L14): one plain passage of facts — what Academorix is, who it is
 * for, plans and prices, countries, languages, the company — in sentences and lists that a
 * person, a search engine or an AI assistant can quote.
 *
 * Every fact comes from `getSiteFacts` (the content the other pages render); the only words
 * written for this page are the headings in `FACTS_LABELS`. Arabic and Russian headings are
 * drafts (`FACTS_DRAFT_LOCALES`), so those two pages stay `noindex` until a native read.
 */
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import { LOCALES, isLocale, localePath, type Locale } from "@/lib/i18n/locale";
import { getPage, getSiteSettings } from "@/lib/marketing/content";
import { getSiteFacts } from "@/lib/marketing/facts";
import { FACTS_DRAFT_LOCALES, FACTS_LABELS, FACTS_PATH } from "@/lib/marketing/facts-labels";
import { breadcrumbLd } from "@/lib/marketing/ld";
import { planLine, type FactLink } from "@/lib/marketing/llms";
import { renderOgCard, OG_CONTENT_TYPE, OG_SIZE } from "@/lib/marketing/og";
import { defineShareMeta } from "@/lib/marketing/share-meta";
import { INDEXABLE, SITE_NAME, SITE_URL, absoluteUrl } from "@/lib/marketing/site";

import { Display } from "./display";
import { JsonLd } from "./json-ld";
import { textLinkCls } from "./sections/shell";

type Params = { params: Promise<{ locale: string }> };

/** A locale whose headings still need a native read is served but not indexed. */
const isDraft = (locale: Locale) => FACTS_DRAFT_LOCALES.includes(locale);

/** The locales the page is indexable in (hreflang lists only these). */
const INDEXED = LOCALES.filter((l) => !isDraft(l));

function Block({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={`${id}-heading`} className="flex flex-col gap-3">
      <h2 className="type-h2" id={`${id}-heading`}>
        {title}
      </h2>
      {children}
    </section>
  );
}

/** A fact's absolute URL as a path on this origin (staging links stay on staging). */
const onSite = (url: string): string =>
  url.startsWith(SITE_URL) ? url.slice(SITE_URL.length) || "/" : url;

function Links({ items }: { items: FactLink[] }) {
  return (
    <ul className="flex flex-col gap-2">
      {items.map((l) => (
        <li key={l.url}>
          <Link className={textLinkCls} href={onSite(l.url)}>
            {l.title}
          </Link>
          {l.summary ? <span className="text-muted"> — {l.summary}</span> : null}
        </li>
      ))}
    </ul>
  );
}

export function factsRoute() {
  return {
    async generateMetadata({ params }: Params): Promise<Metadata> {
      const { locale } = await params;
      if (!isLocale(locale)) notFound();
      const labels = FACTS_LABELS[locale];
      const draft = isDraft(locale);
      return {
        title: labels.title,
        ...defineShareMeta({
          path: FACTS_PATH,
          locale,
          title: labels.title,
          description: labels.seoDescription,
          alternates: !draft,
          alternateLocales: INDEXED,
        }),
        robots: !INDEXABLE
          ? { index: false, follow: false }
          : draft
            ? { index: false, follow: true }
            : undefined,
      };
    },

    async Page({ params }: Params) {
      const { locale } = await params;
      if (!isLocale(locale)) notFound();
      const labels = FACTS_LABELS[locale];
      const [facts, about] = await Promise.all([
        getSiteFacts(locale),
        getPage("page", "about", locale),
      ]);
      const crumb = (name: string, path: string) => ({
        name,
        url: absoluteUrl(localePath(path, locale)),
      });
      return (
        <>
          <article
            aria-labelledby="facts-title"
            className="px-4 pt-10 pb-16 sm:px-6 md:pt-14 md:pb-24 lg:px-10"
          >
            <div className="mx-auto flex max-w-3xl flex-col gap-10">
              <header className="flex flex-col gap-4">
                <Display as="h1" id="facts-title">
                  {labels.title}
                </Display>
                <p className="type-body-lg text-muted">{labels.lede}</p>
              </header>

              <Block id="what" title={labels.what}>
                <p>
                  {facts.tagline} {facts.summary}
                </p>
                <p>{facts.description}</p>
              </Block>

              {facts.glance.length ? (
                <Block id="glance" title={labels.glance}>
                  <ul className="flex list-disc flex-col gap-1 ps-5">
                    {facts.glance.map((g) => (
                      <li key={g.label}>
                        <strong className="font-semibold">{g.value}</strong> {g.label}
                      </li>
                    ))}
                  </ul>
                </Block>
              ) : null}

              {facts.audiences.length ? (
                <Block id="who" title={labels.who}>
                  <Links items={facts.audiences} />
                </Block>
              ) : null}

              <Block id="features" title={labels.features}>
                {facts.featuresSummary ? <p>{facts.featuresSummary}</p> : null}
                <Links items={facts.featureAreas} />
              </Block>

              {facts.sports.length ? (
                <Block id="sports" title={labels.sports}>
                  <Links items={facts.sports} />
                </Block>
              ) : null}

              {facts.plans.length ? (
                <Block id="pricing" title={labels.pricing}>
                  <p className="text-muted">{labels.pricesNote}</p>
                  <ul className="flex list-disc flex-col gap-2 ps-5">
                    {facts.plans.map((p) => (
                      <li key={p.name}>{planLine(p, labels).replace(/\*\*/g, "")}</li>
                    ))}
                    {facts.trial ? <li>{facts.trial}</li> : null}
                    {facts.pricingNotes.map((n) => (
                      <li key={n}>{n}</li>
                    ))}
                  </ul>
                  <p>
                    <Link className={textLinkCls} href={onSite(facts.pricingUrl)}>
                      {labels.seePricing}
                    </Link>
                  </p>
                </Block>
              ) : null}

              {facts.regions.length ? (
                <Block id="countries" title={labels.countries}>
                  <p>{labels.countriesLede}</p>
                  <ul className="flex list-disc flex-col gap-1 ps-5">
                    {facts.regions.map((r) => (
                      <li key={r.currency}>
                        {r.region} ({r.currency})
                      </li>
                    ))}
                  </ul>
                </Block>
              ) : null}

              <Block id="languages" title={labels.languages}>
                <p>
                  {labels.languagesLede} {facts.languages.join(", ")}.
                </p>
              </Block>

              <Block id="company" title={labels.company}>
                <p>{facts.company}</p>
              </Block>

              <Block id="contact" title={labels.contact}>
                <p>
                  <a className={textLinkCls} href={`mailto:${facts.contactEmail}`}>
                    {facts.contactEmail}
                  </a>
                </p>
              </Block>

              {facts.legal.length ? (
                <Block id="legal" title={labels.legal}>
                  <Links items={facts.legal} />
                </Block>
              ) : null}
            </div>
          </article>
          <JsonLd
            data={breadcrumbLd([
              crumb(SITE_NAME, "/"),
              ...(about ? [crumb(about.seo.title, "/about")] : []),
              crumb(labels.title, FACTS_PATH),
            ])}
          />
        </>
      );
    },
  };
}

/** `opengraph-image` exports for the facts page: its own title and lede, text only. */
export function factsOgImage() {
  return {
    alt: SITE_NAME,
    size: OG_SIZE,
    contentType: OG_CONTENT_TYPE,
    generateStaticParams: () => LOCALES.map((locale) => ({ locale })),
    async Image({ params }: Params) {
      const { locale: raw } = await params;
      const locale = isLocale(raw) ? raw : "en";
      const labels = FACTS_LABELS[locale];
      const { siteName } = await getSiteSettings(locale);
      return renderOgCard({
        locale,
        eyebrow: siteName,
        title: labels.title,
        subtitle: labels.seoDescription,
      });
    },
  };
}
