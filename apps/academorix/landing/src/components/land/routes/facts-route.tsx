/**
 * `/about/facts` (GEO audit L14): one plain passage of facts — what Academorix is, who it is
 * for, plans and prices, countries, languages, the company — in sentences and lists that a
 * person, a search engine or an AI assistant can quote.
 *
 * Every fact comes from `getSiteFacts` (the content the other pages render); the only words
 * written for this page are the headings in `FACTS_LABELS`. A locale listed in
 * `FACTS_DRAFT_LOCALES` (none today) stays `noindex` until its headings have a native read.
 */
import { ArrowUpRightFromSquare } from "@gravity-ui/icons";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import {
  LOCALES,
  PRERENDERED_LOCALES,
  copyLocale,
  isLocale,
  localePath,
  type Locale,
} from "@/src/functions/i18n/locale.function";
import { getPage, getSiteSettings } from "@/src/constants/marketing/content";
import { getSiteFacts } from "@/src/functions/marketing/facts.function";
import {
  FACTS_DRAFT_LOCALES,
  FACTS_LABELS,
  FACTS_PATH,
} from "@/src/functions/marketing/facts-labels.function";
import { breadcrumbLd } from "@/src/functions/marketing/ld.function";
import { planLine, type FactLink } from "@/src/functions/marketing/llms.function";
import { renderOgCard, OG_CONTENT_TYPE, OG_SIZE } from "@/src/functions/marketing/og";
import { defineShareMeta } from "@/src/functions/marketing/share-meta.function";
import {
  INDEXABLE,
  SITE_NAME,
  SITE_URL,
  absoluteUrl,
} from "@/src/functions/marketing/site.function";

import { Bars, Eyebrow, More, Slab, Title } from "@/src/components/land/kit/base";

import { JsonLd } from "../util/json-ld";

type Params = { params: Promise<{ locale: string }> };

/** A locale whose headings still need a native read is served but not indexed. */
const isDraft = (locale: Locale) => FACTS_DRAFT_LOCALES.includes(locale);

/** The locales the page is indexable in (hreflang lists only these). */
const INDEXED = LOCALES.filter((l) => !isDraft(l));

function Block({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section
      aria-labelledby={`${id}-heading`}
      className="grid gap-3 border-t border-separator py-8 md:grid-cols-[14rem_minmax(0,1fr)] md:gap-10"
    >
      <h2 className="ld-h4 font-semibold" id={`${id}-heading`}>
        {title}
      </h2>
      <div className="ld-body flex min-w-0 flex-col items-start gap-3">{children}</div>
    </section>
  );
}

/** A fact's absolute URL as a path on this origin (staging links stay on staging). */
const onSite = (url: string): string =>
  url.startsWith(SITE_URL) ? url.slice(SITE_URL.length) || "/" : url;

function Links({ items }: { items: FactLink[] }) {
  return (
    <ul className="flex w-full flex-col gap-3">
      {items.map((l) => (
        <li key={l.url} className="flex flex-col items-start gap-0.5">
          <More href={onSite(l.url)}>{l.title}</More>
          {l.summary ? <span className="ld-small text-muted">{l.summary}</span> : null}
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
      const labels = FACTS_LABELS[copyLocale(locale)];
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
      const labels = FACTS_LABELS[copyLocale(locale)];
      const [facts, about, settings] = await Promise.all([
        getSiteFacts(locale),
        getPage("page", "about", locale),
        getSiteSettings(locale),
      ]);
      const crumb = (name: string, path: string) => ({
        name,
        url: absoluteUrl(localePath(path, locale)),
      });
      return (
        <>
          <section aria-labelledby="facts-title" className="ld-hero">
            <Slab tone="soft" />
            <div className="ld-wrap">
              <Bars className="abs end-(--ld-gutter) top-(--ld-sec) max-[899px]:hidden" size="lg" />
              <div className="flex max-w-3xl flex-col items-start gap-6">
                {about ? <Eyebrow>{about.title}</Eyebrow> : null}
                <Title as="h1" id="facts-title" size="display">
                  {labels.title}
                </Title>
                <p className="ld-lead text-muted">{labels.lede}</p>
              </div>
            </div>
          </section>
          <div className="ld-sec tight flush-top">
            <article aria-labelledby="facts-title" className="ld-narrow flex flex-col">
              <Block id="what" title={labels.what}>
                <p>
                  {facts.tagline} {facts.summary}
                </p>
                <p className="text-muted">{facts.description}</p>
              </Block>

              {facts.glance.length ? (
                <Block id="glance" title={labels.glance}>
                  <ul className="ld-checks">
                    {facts.glance.map((g) => (
                      <li key={g.label}>
                        <span>
                          <strong className="font-semibold">{g.value}</strong> {g.label}
                        </span>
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
                  <p className="ld-small text-muted">{labels.pricesNote}</p>
                  <ul className="ld-checks">
                    {facts.plans.map((p) => (
                      <li key={p.name}>{planLine(p, labels).replace(/\*\*/g, "")}</li>
                    ))}
                    {facts.trial ? <li>{facts.trial}</li> : null}
                    {facts.pricingNotes.map((n) => (
                      <li key={n}>{n}</li>
                    ))}
                  </ul>
                  <More href={onSite(facts.pricingUrl)}>{labels.seePricing}</More>
                </Block>
              ) : null}

              {facts.regions.length ? (
                <Block id="countries" title={labels.countries}>
                  <p>{labels.countriesLede}</p>
                  <ul className="flex flex-wrap gap-2">
                    {facts.regions.map((r) => (
                      <li key={r.currency} className="ld-chip">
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
                <a className="ld-more" href={`mailto:${facts.contactEmail}`}>
                  <span dir="ltr">{facts.contactEmail}</span>
                  <ArrowUpRightFromSquare
                    aria-hidden="true"
                    className="size-3 flex-none opacity-70 rtl:-scale-x-100"
                  />
                  <span className="sr-only"> {settings.labels.library.opensInNewTab}</span>
                </a>
              </Block>

              {facts.legal.length ? (
                <Block id="legal" title={labels.legal}>
                  <Links items={facts.legal} />
                </Block>
              ) : null}
            </article>
          </div>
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
    generateStaticParams: () => PRERENDERED_LOCALES.map((locale) => ({ locale })),
    async Image({ params }: Params) {
      const { locale: raw } = await params;
      const locale = isLocale(raw) ? raw : "en";
      const labels = FACTS_LABELS[copyLocale(locale)];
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
