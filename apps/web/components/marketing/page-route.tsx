import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { TranslationNotice } from "@/components/site/translation-notice";
import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/locale";
import { getAll, getPage, type AnyDoc, type DocType } from "@/lib/marketing/content";
import { docMetadata } from "@/lib/marketing/seo";

import { DocPage } from "./doc-page";
import { JsonLd } from "./json-ld";

/** A document in a locale, with the "translation pending" notice when it is incomplete. */
export function LocalizedDocPage({ doc, locale }: { doc: AnyDoc; locale: Locale }) {
  return (
    <>
      {locale !== DEFAULT_LOCALE && doc.translationPending ? <TranslationNotice locale={locale} /> : null}
      <DocPage doc={doc} />
    </>
  );
}

/**
 * Route exports for a single `page` document served at a fixed path. Each locale's route file
 * is a two-liner over this (`app/(en)/pricing/page.tsx`, `app/ar/pricing/page.tsx`).
 */
export function pageRoute(
  slug: string,
  locale: Locale = DEFAULT_LOCALE,
  opts: { absoluteTitle?: boolean; jsonLd?: Record<string, unknown> } = {},
) {
  return {
    async generateMetadata(): Promise<Metadata> {
      const doc = await getPage("page", slug, locale);
      return doc ? docMetadata(doc, { locale, absoluteTitle: opts.absoluteTitle }) : {};
    },
    async Page() {
      const doc = await getPage("page", slug, locale);
      if (!doc) notFound();
      return (
        <>
          <LocalizedDocPage doc={doc} locale={locale} />
          {opts.jsonLd ? <JsonLd data={opts.jsonLd} /> : null}
        </>
      );
    },
  };
}

/** Route exports for `/<base>/[slug]` over every document of a type. */
export function collectionRoute(type: Exclude<DocType, "page">, locale: Locale = DEFAULT_LOCALE) {
  type Params = { params: Promise<{ slug: string }> };
  return {
    async generateStaticParams() {
      return (await getAll(type, locale)).map((d) => ({ slug: d.slug }));
    },
    async generateMetadata({ params }: Params): Promise<Metadata> {
      const doc = await getPage(type, (await params).slug, locale);
      return doc ? docMetadata(doc, { locale }) : {};
    },
    async Page({ params }: Params) {
      const doc = await getPage(type, (await params).slug, locale);
      if (!doc) notFound();
      return <LocalizedDocPage doc={doc} locale={locale} />;
    },
  };
}
