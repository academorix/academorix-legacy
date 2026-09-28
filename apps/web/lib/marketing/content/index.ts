/**
 * The one content loader. Pages call `getPage` / `getAll` / `getNavigation` /
 * `getSiteSettings` and nothing else.
 *
 * Content comes from Sanity (project 8h1qe8ww, dataset production) via GROQ in
 * `lib/sanity/queries.ts`. The local TS content (`./local.ts`) is the fallback:
 *
 * - Sanity unreachable, disabled (`SANITY_DISABLED=1`) or erroring → local content;
 * - the dataset has **no** documents of the requested type yet → local content;
 * - the dataset has documents of the type but not this slug → `null` (a real 404), except for
 *   `page` documents, whose routes exist in code: those fall back to the local page by slug.
 *
 * Locales: English is the base. Other locales resolve per document — the dataset's translation,
 * else the local stub (`./ar.ts`) while the dataset has none of that type, else the English
 * document marked `translationPending` — and every internal `href` is rewritten for the locale.
 *
 * Every read is tagged (`sanity`, `sanity:<type>`, `sanity:<type>:<slug>`) so the GROQ webhook
 * at `/api/revalidate` refreshes exactly what changed.
 */
import { sanityFetch } from "@/lib/sanity/fetch";
import { toDoc, toNavigation } from "@/lib/sanity/normalize";
import {
  DOC_BY_SLUG_QUERY,
  DOCS_BY_TYPE_QUERY,
  NAVIGATION_QUERY,
  SITE_SETTINGS_QUERY,
} from "@/lib/sanity/queries";
import type {
  DOC_BY_SLUG_QUERY_RESULT,
  DOCS_BY_TYPE_QUERY_RESULT,
  NAVIGATION_QUERY_RESULT,
  SITE_SETTINGS_QUERY_RESULT,
} from "@/lib/sanity/sanity.types";

import { localizeHrefs } from "@/lib/i18n/content";
import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/locale";

import { AR_PAGES, AR_SITE_SETTINGS, translateDoc, translateNavigation } from "./ar";
import { LOCAL_DOCS, LOCAL_NAVIGATION, LOCAL_SITE_SETTINGS } from "./local";
import type { AnyDoc, DocType, DocTypeMap, NavigationDoc, SanityImageRef, SiteSettingsDoc } from "./schema";

async function getAllEn<T extends DocType>(type: T): Promise<DocTypeMap[T][]> {
  const res = await sanityFetch<DOCS_BY_TYPE_QUERY_RESULT>({
    query: DOCS_BY_TYPE_QUERY,
    params: { type, language: DEFAULT_LOCALE },
    tags: [`sanity:${type}`],
  });
  const local = LOCAL_DOCS[type] as readonly DocTypeMap[T][];
  if (!res || res.count === 0) return [...local];
  const docs = res.docs.map((d) => toDoc(d) as DocTypeMap[T]);
  if (type !== "page") return docs;
  // Fixed-route pages not yet imported (see getPageEn) still count.
  const have = new Set(docs.map((d) => d.slug));
  return [...docs, ...local.filter((d) => !have.has(d.slug))];
}

async function getPageEn<T extends DocType>(type: T, slug: string): Promise<DocTypeMap[T] | null> {
  const res = await sanityFetch<DOC_BY_SLUG_QUERY_RESULT>({
    query: DOC_BY_SLUG_QUERY,
    params: { type, slug, language: DEFAULT_LOCALE },
    tags: [`sanity:${type}`, `sanity:${type}:${slug}`],
  });
  if (res?.doc) return toDoc(res.doc) as DocTypeMap[T];
  const local = (LOCAL_DOCS[type] as readonly DocTypeMap[T][]).find((d) => d.slug === slug) ?? null;
  // A `page` backs a fixed route that exists in code, so a page added locally but not yet
  // imported still renders from the local content; collection slugs 404 once the type exists.
  if (res && res.count > 0 && type !== "page") return null;
  return local;
}

/**
 * A non-default-locale version of an English document:
 * - the dataset's own translation when it has one;
 * - while the dataset holds **no** document of this type in the locale, the local stub
 *   (`./ar.ts`, the same content `seed/landing-ar.ndjson` imports) applied to the English doc;
 * - otherwise the English document, marked `translationPending`.
 */
function fallbackTranslation<D extends AnyDoc>(en: D, locale: Locale, datasetHasLocale: boolean): D {
  const stub = locale === "ar" && en._type === "page" && !datasetHasLocale ? AR_PAGES[en.slug] : undefined;
  return stub ? translateDoc(en, stub) : { ...en, translationPending: true };
}

/** Every document of a type in `locale` (one per English document — every page exists in every locale). */
export async function getAll<T extends DocType>(type: T, locale: Locale = DEFAULT_LOCALE): Promise<DocTypeMap[T][]> {
  const en = await getAllEn(type);
  if (locale === DEFAULT_LOCALE) return en;
  const res = await sanityFetch<DOCS_BY_TYPE_QUERY_RESULT>({
    query: DOCS_BY_TYPE_QUERY,
    params: { type, language: locale },
    tags: [`sanity:${type}`],
  });
  const translated = new Map((res?.docs ?? []).map((d) => [d.slug, toDoc(d) as DocTypeMap[T]]));
  return en.map((doc) =>
    localizeHrefs(translated.get(doc.slug) ?? fallbackTranslation(doc, locale, translated.size > 0), locale),
  );
}

export async function getPage<T extends DocType>(
  type: T,
  slug: string,
  locale: Locale = DEFAULT_LOCALE,
): Promise<DocTypeMap[T] | null> {
  if (locale === DEFAULT_LOCALE) return getPageEn(type, slug);
  const [res, en] = await Promise.all([
    sanityFetch<DOC_BY_SLUG_QUERY_RESULT>({
      query: DOC_BY_SLUG_QUERY,
      params: { type, slug, language: locale },
      tags: [`sanity:${type}`, `sanity:${type}:${slug}`],
    }),
    getPageEn(type, slug),
  ]);
  if (res?.doc) return localizeHrefs(toDoc(res.doc) as DocTypeMap[T], locale);
  if (!en) return null;
  return localizeHrefs(fallbackTranslation(en, locale, (res?.langCount ?? 0) > 0), locale);
}

export async function getNavigation(locale: Locale = DEFAULT_LOCALE): Promise<NavigationDoc> {
  const fetchNav = (language: Locale) =>
    sanityFetch<NAVIGATION_QUERY_RESULT>({
      query: NAVIGATION_QUERY,
      params: { language },
      tags: ["sanity:navigation"],
    });
  const en = await fetchNav(DEFAULT_LOCALE);
  const base = en ? toNavigation(en) : LOCAL_NAVIGATION;
  if (locale === DEFAULT_LOCALE) return base;
  const own = await fetchNav(locale);
  return localizeHrefs(own ? toNavigation(own) : translateNavigation(base), locale);
}

export async function getSiteSettings(locale: Locale = DEFAULT_LOCALE): Promise<SiteSettingsDoc> {
  const res = await sanityFetch<SITE_SETTINGS_QUERY_RESULT>({
    query: SITE_SETTINGS_QUERY,
    params: { language: locale },
    tags: ["sanity:siteSettings"],
  });
  const local = locale === "ar" ? { ...LOCAL_SITE_SETTINGS, ...AR_SITE_SETTINGS } : LOCAL_SITE_SETTINGS;
  if (!res) return local;
  return {
    ...local,
    siteName: res.siteName,
    description: res.description,
    ogImage: (res.ogImage ?? undefined) as SanityImageRef | undefined,
  };
}

/** Public path of a document. */
export function pathOf(doc: AnyDoc): string {
  switch (doc._type) {
    case "page":
      return doc.path;
    case "sport":
      return `/sports/${doc.slug}`;
    case "solution":
      return `/solutions/${doc.slug}`;
    case "resource":
      return `/resources/${doc.slug}`;
    case "legal":
      return `/legal/${doc.slug}`;
  }
}

export type * from "./schema";
