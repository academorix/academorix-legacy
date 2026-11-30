/**
 * Route exports for `/pricing/add-ons/[slug]`: the sixteen add-on pages, one `page` document each
 * (slug `add-on-<slug>`, path `/pricing/add-ons/<slug>`). Same pattern as `productRoute()`
 * (`src/components/land/page-route.tsx`): static params from the documents, metadata from the
 * document's SEO, an unknown slug is `notFound()`. Adds the page's breadcrumb and FAQ JSON-LD.
 * The pages are listed in the sitemap by their documents (their `path`).
 */
import type { Metadata } from "next";
import { stegaClean } from "next-sanity";
import { notFound } from "next/navigation";

import { LocalizedDocPage } from "@/src/components/land/page-route";
import { JsonLd } from "@/src/components/land/util/json-ld";
import { isLocale, localePath } from "@/src/functions/i18n/locale.function";
import { getPage, pathOf } from "@/src/constants/marketing/content";
import { breadcrumbLd, faqLd } from "@/src/functions/marketing/ld.function";
import { docMetadata } from "@/src/functions/marketing/seo.function";
import { SITE_NAME, absoluteUrl } from "@/src/functions/marketing/site.function";

import { ADDON_PREFIX, addOnSlugs } from "./og";

// Which add-on pages exist and their share images: `./og.ts`, which the share image reads without
// this page renderer.
export { ADDON_PREFIX, addOnOg, addOnSlugs } from "./og";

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
