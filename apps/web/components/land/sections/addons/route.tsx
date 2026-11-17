/**
 * Route exports for `/pricing/add-ons/[slug]`: the sixteen add-on pages, one `page` document each
 * (slug `add-on-<slug>`, path `/pricing/add-ons/<slug>`). Same pattern as `productRoute()`
 * (`components/land/page-route.tsx`): static params from the documents, metadata from the
 * document's SEO, an unknown slug is `notFound()`. Adds the page's breadcrumb and FAQ JSON-LD.
 * The pages are listed in the sitemap by their documents (their `path`).
 */
import type { Metadata } from "next";
import { stegaClean } from "next-sanity";
import { notFound } from "next/navigation";

import { LocalizedDocPage } from "@/components/land/page-route";
import { JsonLd } from "@/components/land/util/json-ld";
import {
  PRERENDERED_LOCALES,
  copyLocale,
  isLocale,
  localePath,
  type Locale,
} from "@/lib/i18n/locale";
import { getAll, getPage, pathOf } from "@/lib/marketing/content";
import { breadcrumbLd, faqLd } from "@/lib/marketing/ld";
import { OG_CONTENT_TYPE, OG_SIZE, renderDocOg } from "@/lib/marketing/og";
import { docMetadata } from "@/lib/marketing/seo";
import { SITE_NAME, absoluteUrl } from "@/lib/marketing/site";

/** Slug of the `page` document of `/pricing/add-ons/<slug>`: `add-on-<slug>`. */
export const ADDON_PREFIX = "add-on-";
const BASE = "/pricing/add-ons";

/** The add-on pages that have a document, for a locale. */
export async function addOnSlugs(locale: Locale): Promise<string[]> {
  return (await getAll("page", locale))
    .filter(
      (d) =>
        d.slug.startsWith(ADDON_PREFIX) &&
        d.path === `${BASE}/${d.slug.slice(ADDON_PREFIX.length)}`,
    )
    .map((d) => d.slug.slice(ADDON_PREFIX.length));
}

type Params = { params: Promise<{ locale: string; slug: string }> };

export function addOnRoute() {
  return {
    async generateStaticParams({ params }: { params: { locale: string } }) {
      const { locale } = params;
      if (!isLocale(locale)) return [];
      return (await addOnSlugs(locale)).map((slug) => ({ slug }));
    },
    async generateMetadata({ params }: Params): Promise<Metadata> {
      const { locale, slug } = await params;
      if (!isLocale(locale)) notFound();
      const doc = await getPage("page", `${ADDON_PREFIX}${slug}`, locale);
      return doc ? docMetadata(doc, { locale }) : {};
    },
    async Page({ params }: Params) {
      const { locale, slug } = await params;
      if (!isLocale(locale)) notFound();
      const doc = await getPage("page", `${ADDON_PREFIX}${slug}`, locale);
      if (!doc) notFound();
      const crumb = (name: string, p: string) => ({
        name: stegaClean(name),
        url: absoluteUrl(localePath(p, locale)),
      });
      const hub = await getPage("page", "pricing-add-ons", locale);
      const questions = doc.sections.find((s) => s._type === "addOnQuestions") as
        | { items: { q: string; a: string }[] }
        | undefined;
      return (
        <>
          <LocalizedDocPage doc={doc} locale={locale} />
          <JsonLd
            data={breadcrumbLd([
              crumb(SITE_NAME, "/"),
              ...(hub ? [crumb(hub.seo.title, pathOf(hub))] : []),
              crumb(doc.title, pathOf(doc)),
            ])}
          />
          {questions?.items.length ? <JsonLd data={faqLd(questions.items)} /> : null}
        </>
      );
    },
  };
}

/** `opengraph-image` exports for the same pages. */
export const addOnOg = {
  alt: "Academorix",
  size: OG_SIZE,
  contentType: OG_CONTENT_TYPE,
  async generateStaticParams() {
    const out: { locale: string; slug: string }[] = [];
    for (const locale of PRERENDERED_LOCALES)
      for (const slug of await addOnSlugs(locale)) out.push({ locale, slug });
    return out;
  },
  async Image({ params }: Params) {
    const { locale, slug } = await params;
    const l = copyLocale(locale);
    return renderDocOg(await getPage("page", `${ADDON_PREFIX}${slug}`, l), l);
  },
};
