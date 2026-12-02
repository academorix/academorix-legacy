import type { Metadata } from "next";
import { stegaClean } from "next-sanity";
import { notFound } from "next/navigation";

import { PrivacyLeadContact } from "./util/privacy-lead";
import { TranslationNotice } from "./util/translation-notice";
import {
  DEFAULT_LOCALE,
  LOCALE_META,
  isLocale,
  localePath,
  type Locale,
} from "@/src/functions/i18n/locale.function";
import {
  getAll,
  getPage,
  getSiteSettings,
  pathOf,
  type AnyDoc,
  type DocType,
  type SiteSettingsDoc,
} from "@/src/constants/marketing/content";
import {
  breadcrumbLd,
  organizationId,
  webPageKind,
  webPageLd,
} from "@/src/functions/marketing/ld.function";
import { docMetadata } from "@/src/functions/marketing/seo.function";
import { SITE_NAME, SITE_URL, absoluteUrl } from "@/src/functions/marketing/site.function";
import {
  PRODUCT_PREFIX,
  productAreas,
} from "@/src/constants/marketing/content/product-areas.constant";
import { noticeKind } from "@/src/functions/marketing/translation-notice.function";
import { isPinnedDoc } from "@/src/constants/marketing/content/legal-pin.constant";
import { legalLangAttrs } from "@/src/constants/marketing/content/legal-text.constant";

import { DocPage } from "./doc-page";
import { JsonLd } from "./util/json-ld";

/**
 * A document in a locale. A pending translation shows a notice (`noticeKind`): an approved legal
 * document not final in the locale "Translation pending. The English version prevails.", any other
 * legal document "Pending legal review", otherwise "Translation pending". The privacy policy ends
 * with the platform's Privacy Lead contact once an operator set one (ACA-2014). A pinned legal page in
 * a language with no native review recorded is the approved English text (`dictionaryFor`): it is
 * marked `lang="en"` and `dir="ltr"`, so a right-to-left page reads it in order (ACA-2837).
 */
export function LocalizedDocPage({ doc, locale }: { doc: AnyDoc; locale: Locale }) {
  const notice = locale !== DEFAULT_LOCALE && doc.translationPending;
  const legal = isPinnedDoc(doc) ? legalLangAttrs(locale) : {};
  return (
    <>
      {notice ? <TranslationNotice kind={noticeKind(doc)} locale={locale} /> : null}
      {legal.lang ? (
        <div className="contents" {...legal}>
          <DocPage doc={doc} locale={locale} />
        </div>
      ) : (
        <DocPage doc={doc} locale={locale} />
      )}
      {doc._type === "legal" && doc.slug === "privacy" ? <PrivacyLeadContact /> : null}
      <DocPageLd doc={doc} locale={locale} />
      {doc._type === "page" ? null : <DocBreadcrumbLd doc={doc} locale={locale} />}
    </>
  );
}

/**
 * The page's own node (SEO-T15): a WebPage, or an AboutPage / ContactPage for those two pages, with
 * the page's own title and description, its site and the one Organization node as publisher.
 */
function DocPageLd({ doc, locale }: { doc: AnyDoc; locale: Locale }) {
  const path = pathOf(doc);
  return (
    <JsonLd
      data={webPageLd({
        kind: webPageKind(path),
        name: stegaClean(doc.seo.title),
        description: stegaClean(doc.seo.description ?? ""),
        url: absoluteUrl(localePath(path, locale)),
        // The same language tag as the WebSite node of the shell (`htmlLang`).
        inLanguage: LOCALE_META[locale].htmlLang,
        siteUrl: SITE_URL,
        siteName: SITE_NAME,
        publisherId: organizationId(SITE_URL),
      })}
    />
  );
}

/** BreadcrumbList for a collection document: home → its index page (e.g. /solutions) → itself. */
async function DocBreadcrumbLd({ doc, locale }: { doc: AnyDoc; locale: Locale }) {
  const path = pathOf(doc);
  const index = await getPage("page", path.split("/")[1] ?? "", locale);
  const crumb = (name: string, p: string) => ({
    name: stegaClean(name),
    url: absoluteUrl(localePath(p, locale)),
  });
  return (
    <JsonLd
      data={breadcrumbLd([
        crumb(SITE_NAME, "/"),
        ...(index ? [crumb(index.seo.title, pathOf(index))] : []),
        crumb(doc.seo.title, path),
      ])}
    />
  );
}

/**
 * Route exports for a single `page` document served at a fixed path.
 * Reads locale from route params (dynamic `[locale]` segment).
 */
export function pageRoute(
  slug: string,
  opts: {
    absoluteTitle?: boolean;
    jsonLd?: (
      settings: SiteSettingsDoc,
      locale: Locale,
    ) =>
      | Record<string, unknown>
      | Record<string, unknown>[]
      | Promise<Record<string, unknown> | Record<string, unknown>[]>;
  } = {},
) {
  type Params = { params: Promise<{ locale: string }> };
  return {
    async generateMetadata({ params }: Params): Promise<Metadata> {
      const { locale } = await params;
      if (!isLocale(locale)) notFound();
      const doc = await getPage("page", slug, locale);
      return doc ? docMetadata(doc, { locale, absoluteTitle: opts.absoluteTitle }) : {};
    },
    async Page({ params }: Params) {
      const { locale } = await params;
      if (!isLocale(locale)) notFound();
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
export function collectionRoute(type: Exclude<DocType, "page">) {
  type Params = { params: Promise<{ locale: string; slug: string }> };
  return {
    async generateStaticParams({ params }: { params: { locale: string; slug: string } }) {
      const { locale } = params;
      if (!isLocale(locale)) return [];
      return (await getAll(type, locale)).map((d) => ({ slug: d.slug }));
    },
    async generateMetadata({ params }: Params): Promise<Metadata> {
      const { locale, slug } = await params;
      if (!isLocale(locale)) notFound();
      const doc = await getPage(type, slug, locale);
      return doc ? docMetadata(doc, { locale }) : {};
    },
    async Page({ params }: Params) {
      const { locale, slug } = await params;
      if (!isLocale(locale)) notFound();
      const doc = await getPage(type, slug, locale);
      if (!doc) notFound();
      return <LocalizedDocPage doc={doc} locale={locale} />;
    },
  };
}

// The product areas are data (`src/constants/marketing/content/product-areas.constant.ts`): the share image reads them
// without this page renderer.
export { PRODUCT_PREFIX, productAreas };

/** Route exports for `/product/[slug]`: one `page` document per part of the platform. */
export function productRoute() {
  type Params = { params: Promise<{ locale: string; slug: string }> };
  return {
    async generateStaticParams({ params }: { params: { locale: string } }) {
      const { locale } = params;
      if (!isLocale(locale)) return [];
      return (await productAreas(locale)).map((slug) => ({ slug }));
    },
    async generateMetadata({ params }: Params): Promise<Metadata> {
      const { locale, slug } = await params;
      if (!isLocale(locale)) notFound();
      const doc = await getPage("page", `${PRODUCT_PREFIX}${slug}`, locale);
      return doc ? docMetadata(doc, { locale }) : {};
    },
    async Page({ params }: Params) {
      const { locale, slug } = await params;
      if (!isLocale(locale)) notFound();
      const doc = await getPage("page", `${PRODUCT_PREFIX}${slug}`, locale);
      if (!doc) notFound();
      return <LocalizedDocPage doc={doc} locale={locale} />;
    },
  };
}
