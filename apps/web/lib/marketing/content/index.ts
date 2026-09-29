/**
 * The one content loader. Pages call `getPage` / `getAll` / `getNavigation` /
 * `getSiteSettings` and nothing else — every word the landing renders comes through here.
 *
 * Content comes from Sanity (project 8h1qe8ww, dataset production) via GROQ in
 * `lib/sanity/queries.ts`. The local snapshot (`./local.ts`, `./ar/*`) is a **build-time
 * fallback only**, used when:
 *
 * - Sanity is unreachable, disabled (`SANITY_DISABLED=1`) or erroring → local content;
 * - the dataset has **no** documents of the requested type yet → local content;
 * - the dataset has documents of the type but not this slug → `null` (a real 404), except for
 *   `page` documents, whose routes exist in code: those fall back to the local page by slug.
 *
 * In production every fallback logs one `[content] fallback` warning per key, so a site
 * silently serving the snapshot shows up in the logs.
 *
 * Locales: English is the base. Arabic resolves per document — the dataset's Arabic document,
 * else the Arabic draft built from the dictionaries in `./ar` (marked `translationPending` only
 * when a string is missing, and always for legal) — and every internal `href` is rewritten.
 *
 * Every read is tagged (`sanity`, `sanity:<type>`, `sanity:<type>:<slug>`) so the GROQ webhook
 * at `/api/revalidate` refreshes exactly what changed.
 */
import { cache } from "react";

import { sanityFetch } from "@/lib/sanity/fetch";
import { toDoc, toNavigation, toSiteSettings } from "@/lib/sanity/normalize";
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

import { arabicDoc, arabicNavigation, arabicSiteSettings } from "./ar";
import { LOCAL_DOCS, LOCAL_NAVIGATION, LOCAL_SITE_SETTINGS } from "./local";
import type { AnyDoc, DocType, DocTypeMap, NavigationDoc, SiteSettingsDoc } from "./schema";

const warned = new Set<string>();

/** Logs once per key, in production only, that the local snapshot stood in for Sanity. */
function fallback(key: string, reason: string): void {
  if (process.env.NODE_ENV !== "production" || warned.has(key)) return;
  warned.add(key);
  console.warn(`[content] fallback: serving the local snapshot for ${key} (${reason}).`);
}

async function getAllEn<T extends DocType>(type: T): Promise<DocTypeMap[T][]> {
  const res = await sanityFetch<DOCS_BY_TYPE_QUERY_RESULT>({
    query: DOCS_BY_TYPE_QUERY,
    params: { type, language: DEFAULT_LOCALE },
    tags: [`sanity:${type}`],
  });
  const local = LOCAL_DOCS[type] as readonly DocTypeMap[T][];
  if (!res || res.count === 0) {
    fallback(`${type}[]`, res ? "no documents of the type" : "Sanity unavailable");
    return [...local];
  }
  const docs = res.docs.map((d) => toDoc(d) as DocTypeMap[T]);
  if (type !== "page") return docs;
  // Fixed-route pages not yet imported (see getPageEn) still count.
  const have = new Set(docs.map((d) => d.slug));
  const missing = local.filter((d) => !have.has(d.slug));
  for (const d of missing) fallback(`${type}:${d.slug}`, "not in the dataset yet");
  return [...docs, ...missing];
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
  if (local) fallback(`${type}:${slug}`, res ? "not in the dataset yet" : "Sanity unavailable");
  return local;
}

/**
 * The Arabic draft of an English document, for when the dataset has no Arabic document for it
 * (yet). Only Arabic has drafts; any other locale gets the English document marked pending.
 */
function fallbackTranslation<D extends AnyDoc>(en: D, locale: Locale): D {
  if (locale !== "ar") return { ...en, translationPending: true };
  fallback(`${en._type}:${en.slug}:${locale}`, "no Arabic document in the dataset");
  return arabicDoc(en).value;
}

/** Every document of a type in `locale` (one per English document — every page exists in every locale). */
export async function getAll<T extends DocType>(
  type: T,
  locale: Locale = DEFAULT_LOCALE,
): Promise<DocTypeMap[T][]> {
  const en = await getAllEn(type);
  if (locale === DEFAULT_LOCALE) return en;
  const res = await sanityFetch<DOCS_BY_TYPE_QUERY_RESULT>({
    query: DOCS_BY_TYPE_QUERY,
    params: { type, language: locale },
    tags: [`sanity:${type}`],
  });
  const translated = new Map((res?.docs ?? []).map((d) => [d.slug, toDoc(d) as DocTypeMap[T]]));
  return en.map((doc) =>
    localizeHrefs(translated.get(doc.slug) ?? fallbackTranslation(doc, locale), locale),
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
  return localizeHrefs(fallbackTranslation(en, locale), locale);
}

export async function getNavigation(locale: Locale = DEFAULT_LOCALE): Promise<NavigationDoc> {
  const fetchNav = (language: Locale) =>
    sanityFetch<NAVIGATION_QUERY_RESULT>({
      query: NAVIGATION_QUERY,
      params: { language },
      tags: ["sanity:navigation"],
    });
  const en = await fetchNav(DEFAULT_LOCALE);
  if (!en) fallback("navigation", "Sanity unavailable or no document");
  const base = en ? toNavigation(en) : LOCAL_NAVIGATION;
  if (locale === DEFAULT_LOCALE) return base;
  const own = await fetchNav(locale);
  if (own) return localizeHrefs(toNavigation(own), locale);
  fallback(`navigation:${locale}`, "no document in the locale");
  return localizeHrefs(locale === "ar" ? arabicNavigation(base).value : base, locale);
}

type Plain = Record<string, unknown>;

/** Dataset values over the local defaults, field by field, so a field the dataset lacks still renders. */
function mergeDefaults<T>(defaults: T, over: unknown): T {
  if (over === undefined || over === null) return defaults;
  if (Array.isArray(defaults) || typeof defaults !== "object" || defaults === null)
    return over as T;
  if (typeof over !== "object" || Array.isArray(over)) return defaults;
  const out: Plain = { ...(defaults as Plain) };
  for (const [k, v] of Object.entries(over as Plain))
    out[k] = mergeDefaults((defaults as Plain)[k], v);
  return out as T;
}

/** Site-wide copy for `locale`. Cached per request: every section and the chrome read it. */
export const getSiteSettings = cache(
  async (locale: Locale = DEFAULT_LOCALE): Promise<SiteSettingsDoc> => {
    const res = await sanityFetch<SITE_SETTINGS_QUERY_RESULT>({
      query: SITE_SETTINGS_QUERY,
      params: { language: locale },
      tags: ["sanity:siteSettings"],
    });
    const local =
      locale === "ar" ? arabicSiteSettings(LOCAL_SITE_SETTINGS).value : LOCAL_SITE_SETTINGS;
    if (!res) {
      fallback(`siteSettings:${locale}`, "Sanity unavailable or no document");
      return localizeHrefs(local, locale);
    }
    const settings = mergeDefaults(local, toSiteSettings(res));
    return localizeHrefs(settings, locale);
  },
);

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
