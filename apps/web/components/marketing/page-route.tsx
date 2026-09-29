import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { TranslationNotice } from "@/components/site/translation-notice";
import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/locale";
import {
  getAll,
  getPage,
  getSiteSettings,
  type AnyDoc,
  type DocType,
  type SiteSettingsDoc,
} from "@/lib/marketing/content";
import { docMetadata } from "@/lib/marketing/seo";

import { DocPage } from "./doc-page";
import { JsonLd } from "./json-ld";

/**
 * A document in a locale. A pending translation shows a notice: for legal documents the
 * "draft translation — English prevails" one, otherwise "translation pending".
 */
export function LocalizedDocPage({ doc, locale }: { doc: AnyDoc; locale: Locale }) {
  const notice = locale !== DEFAULT_LOCALE && doc.translationPending;
  return (
    <>
      {notice ? (
        <TranslationNotice
          kind={doc._type === "legal" ? "legalDraft" : "pending"}
          locale={locale}
        />
      ) : null}
      <DocPage doc={doc} locale={locale} />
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
  opts: {
    absoluteTitle?: boolean;
    jsonLd?: (
      settings: SiteSettingsDoc,
      locale: Locale,
    ) => Record<string, unknown> | Promise<Record<string, unknown>>;
  } = {},
) {
  return {
    async generateMetadata(): Promise<Metadata> {
      const doc = await getPage("page", slug, locale);
      return doc ? docMetadata(doc, { locale, absoluteTitle: opts.absoluteTitle }) : {};
    },
    async Page() {
      const doc = await getPage("page", slug, locale);
      if (!doc) notFound();
      const settings = opts.jsonLd ? await getSiteSettings(locale) : null;
      const jsonLd = opts.jsonLd && settings ? await opts.jsonLd(settings, locale) : null;
      return (
        <>
          <LocalizedDocPage doc={doc} locale={locale} />
          {jsonLd ? <JsonLd data={jsonLd} /> : null}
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
