/**
 * The one content loader. Pages call `getPage` / `getAll` / `getNavigation` /
 * `getSiteSettings` and nothing else — every word the landing renders comes through here.
 *
 * Content comes from Sanity (project 8h1qe8ww, dataset production) via GROQ in
 * `lib/sanity/queries.ts`. The local snapshot (`./local.ts`, `./ar/*`, `./ru/*`) is a **build-time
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
 * Locales: English is the base. Arabic and Russian resolve per document — the dataset's document
 * in the locale, else the draft built from the dictionaries in `./ar` / `./ru` (marked `translationPending` only
 * when a string is missing, and always for legal) — and every internal `href` is rewritten.
 *
 * Every read is tagged (`sanity`, `sanity:<type>`, `sanity:<type>:<slug>`) so the GROQ webhook
 * at `/api/revalidate` refreshes exactly what changed.
 */
import { cache } from "react";

import { sanityFetch } from "@/lib/sanity/fetch";
import { toDoc, toLibraryDoc, toNavigation, toSiteSettings } from "@/lib/sanity/normalize";
import {
  DOC_BY_SLUG_QUERY,
  DOCS_BY_TYPE_QUERY,
  LIBRARY_BY_SLUG_QUERY,
  LIBRARY_BY_TYPE_QUERY,
  NAVIGATION_QUERY,
  SITE_SETTINGS_QUERY,
} from "@/lib/sanity/queries";
import type {
  DOC_BY_SLUG_QUERY_RESULT,
  DOCS_BY_TYPE_QUERY_RESULT,
  LIBRARY_BY_SLUG_QUERY_RESULT,
  LIBRARY_BY_TYPE_QUERY_RESULT,
  NAVIGATION_QUERY_RESULT,
  SITE_SETTINGS_QUERY_RESULT,
} from "@/lib/sanity/sanity.types";

import { localizeHrefs } from "@/lib/i18n/content";
import { DEFAULT_LOCALE, stripLocale, type Locale } from "@/lib/i18n/locale";

import { AR } from "./ar";
import { draftDoc, translate, type Dictionary } from "./translate";
import { RU } from "./ru";
import { sortLibrary } from "./collections";
import { LOCAL_LIBRARY } from "./library";
import { LOCAL_DOCS, LOCAL_NAVIGATION, LOCAL_SITE_SETTINGS } from "./local";
import type {
  AnyDoc,
  DocType,
  DocTypeMap,
  LibraryType,
  LibraryTypeMap,
  NavigationDoc,
  SiteSettingsDoc,
} from "./schema";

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

/**
 * A dataset document still in a shape this code no longer renders (imported before a model
 * change, e.g. `/ai`'s old engine diagram). The local snapshot stands in until the new content
 * is imported, so deploying code before content never breaks a page.
 */
function isStale(doc: AnyDoc): boolean {
  return doc.sections.some(
    (s) =>
      (s._type as string) === "assistantShowcase" ||
      (s._type as string) === "aiPrinciples" ||
      (s._type === "aiEngine" && !Array.isArray((s as { phases?: unknown }).phases)) ||
      // Pricing before the owner-approved plans (2026-09-29): no plan has the per-plan limits
      // (`includedAthletes`) or a yearly price, so every card would read as unlimited.
      (s._type === "pricingPlans" &&
        s.plans.every((p) => p.includedAthletes == null && p.yearly == null)) ||
      // Pricing before the 2026-10-03 decision (no Free plan; a 15-day trial instead): the
      // snapshot's plans and trial band stand in until the new pricing is imported.
      (s._type === "pricingPlans" && s.plans.some((p) => p.id === "free")) ||
      // Pricing before the Founding Academy section (2026-10-16): ads link to `#founding`, so the
      // snapshot stands in until the section is imported.
      (s._type === "pricingPlans" && !doc.sections.some((x) => x._type === "pricingFounding")),
  );
}

async function getPageEn<T extends DocType>(type: T, slug: string): Promise<DocTypeMap[T] | null> {
  const res = await sanityFetch<DOC_BY_SLUG_QUERY_RESULT>({
    query: DOC_BY_SLUG_QUERY,
    params: { type, slug, language: DEFAULT_LOCALE },
    tags: [`sanity:${type}`, `sanity:${type}:${slug}`],
  });
  const own = res?.doc ? (toDoc(res.doc) as DocTypeMap[T]) : null;
  if (own && isStale(own)) {
    const local = (LOCAL_DOCS[type] as readonly DocTypeMap[T][]).find((d) => d.slug === slug);
    if (local) {
      fallback(`${type}:${slug}`, "dataset document predates the content model");
      return local;
    }
  }
  if (own) return own;
  const local = (LOCAL_DOCS[type] as readonly DocTypeMap[T][]).find((d) => d.slug === slug) ?? null;
  // A `page` backs a fixed route that exists in code, so a page added locally but not yet
  // imported still renders from the local content; collection slugs 404 once the type exists.
  if (res && res.count > 0 && type !== "page") return null;
  if (local) fallback(`${type}:${slug}`, res ? "not in the dataset yet" : "Sanity unavailable");
  return local;
}

/** The dictionary that drafts each non-English locale from the English snapshot (`./ar`, `./ru`). */
const DICTIONARIES: Partial<Record<Locale, Dictionary>> = { ar: AR, ru: RU } satisfies Record<
  Exclude<Locale, "en">,
  Dictionary
>;

/** `value` translated into `locale` by its dictionary (English stays as it is). */
function draft<T>(value: T, locale: Locale): T {
  const dict = DICTIONARIES[locale];
  return dict ? translate(value, dict).value : value;
}

/**
 * The locale's draft of an English document, for when the dataset has no document in that
 * locale for it (yet).
 */
function fallbackTranslation<D extends AnyDoc>(en: D, locale: Locale): D {
  const dict = DICTIONARIES[locale];
  if (!dict) return en;
  fallback(`${en._type}:${en.slug}:${locale}`, "no document in the locale in the dataset");
  return draftDoc(en, dict).value;
}

/** Every document of a type in `locale` (one per English document — every page exists in every locale). */
export async function getAll<T extends DocType>(
  type: T,
  locale: Locale = DEFAULT_LOCALE,
): Promise<DocTypeMap[T][]> {
  const en = await getAllEn(type);
  if (locale === DEFAULT_LOCALE) return en.map((doc) => localizeHrefs(doc, locale));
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
  if (locale === DEFAULT_LOCALE) {
    const doc = await getPageEn(type, slug);
    return doc ? localizeHrefs(doc, locale) : null;
  }
  const [res, en] = await Promise.all([
    sanityFetch<DOC_BY_SLUG_QUERY_RESULT>({
      query: DOC_BY_SLUG_QUERY,
      params: { type, slug, language: locale },
      tags: [`sanity:${type}`, `sanity:${type}:${slug}`],
    }),
    getPageEn(type, slug),
  ]);
  const own = res?.doc ? (toDoc(res.doc) as DocTypeMap[T]) : null;
  if (own && !isStale(own)) return localizeHrefs(own, locale);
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
  const [en, settings] = await Promise.all([fetchNav(DEFAULT_LOCALE), getSiteSettings(locale)]);
  if (!en) fallback("navigation", "Sanity unavailable or no document");
  const base = en ? withDefaultCtas(toNavigation(en), LOCAL_NAVIGATION) : LOCAL_NAVIGATION;
  const hidden = hiddenPaths(settings);
  if (locale === DEFAULT_LOCALE) return withoutPaths(localizeHrefs(base, locale), hidden);
  const own = await fetchNav(locale);
  if (own)
    return withoutPaths(
      localizeHrefs(withDefaultCtas(toNavigation(own), draft(LOCAL_NAVIGATION, locale)), locale),
      hidden,
    );
  fallback(`navigation:${locale}`, "no document in the locale");
  return withoutPaths(localizeHrefs(draft(base, locale), locale), hidden);
}

/** Header actions the dataset does not have yet (added to the model before an import) come from the snapshot. */
function withDefaultCtas(nav: NavigationDoc, defaults: NavigationDoc): NavigationDoc {
  return { ...nav, ctas: { ...defaults.ctas, ...nav.ctas } };
}

/**
 * Pages switched off in `siteSettings` (today: Careers, while `careersVisible` is false). Their
 * links leave the menus and the footer, the sitemap skips them and the route redirects.
 */
export function hiddenPaths(settings: Pick<SiteSettingsDoc, "careersVisible">): string[] {
  return settings.careersVisible ? [] : ["/careers"];
}

/** True when `href` (in any locale) is one of `paths`. */
export function isHiddenPath(href: string, paths: readonly string[]): boolean {
  const path = stripLocale(href.split(/[?#]/)[0] || "/");
  return paths.includes(path);
}

function withoutPaths(nav: NavigationDoc, paths: readonly string[]): NavigationDoc {
  if (!paths.length) return nav;
  const keep = <I extends { href: string }>(items: I[]) =>
    items.filter((i) => !isHiddenPath(i.href, paths));
  return {
    ...nav,
    menus: nav.menus.map((m) => ({
      ...m,
      groups: m.groups?.map((g) => ({ ...g, items: keep(g.items) })),
    })),
    footer: nav.footer.map((c) => ({ ...c, items: keep(c.items) })),
    footerLinks: keep(nav.footerLinks),
  };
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
    const local = draft(LOCAL_SITE_SETTINGS, locale);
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

/* ------------------------------------------------------------ resource library */

type Lib<T extends LibraryType> = LibraryTypeMap[T];

async function fetchLibrary<T extends LibraryType>(type: T, language: Locale) {
  const res = await sanityFetch<LIBRARY_BY_TYPE_QUERY_RESULT>({
    query: LIBRARY_BY_TYPE_QUERY,
    params: { type, language },
    tags: [`sanity:${type}`],
  });
  return res && { count: res.count, docs: res.docs.map((d) => toLibraryDoc(d) as Lib<T>) };
}

/**
 * Every published library document of a type in `locale`, in display order.
 *
 * Library documents are translated as whole documents, so the fallbacks differ from pages:
 * no documents of the type in the dataset (or Sanity unavailable) → the local snapshot for the
 * locale; documents exist but none in this locale yet → the English ones, marked pending.
 */
export async function getLibrary<T extends LibraryType>(
  type: T,
  locale: Locale = DEFAULT_LOCALE,
): Promise<Lib<T>[]> {
  const res = await fetchLibrary(type, locale);
  const local = () => [...(LOCAL_LIBRARY[type][locale] as readonly Lib<T>[])];
  let docs: Lib<T>[];
  if (!res || res.count === 0) {
    fallback(`${type}[]:${locale}`, res ? "no documents of the type" : "Sanity unavailable");
    docs = local();
  } else if (res.docs.length === 0 && locale !== DEFAULT_LOCALE) {
    fallback(`${type}[]:${locale}`, "no documents in the locale");
    const en = await fetchLibrary(type, DEFAULT_LOCALE);
    docs = (en?.docs ?? []).map((d) => ({ ...d, translationPending: true }));
  } else {
    docs = res.docs;
  }
  return sortLibrary<T>(docs).map((d) => localizeHrefs(d, locale));
}

/** One library document by slug, or `null` (a real 404) when the type exists but the slug doesn't. */
export async function getLibraryEntry<T extends LibraryType>(
  type: T,
  slug: string,
  locale: Locale = DEFAULT_LOCALE,
): Promise<Lib<T> | null> {
  const fetchOne = (language: Locale) =>
    sanityFetch<LIBRARY_BY_SLUG_QUERY_RESULT>({
      query: LIBRARY_BY_SLUG_QUERY,
      params: { type, slug, language },
      tags: [`sanity:${type}`, `sanity:${type}:${slug}`],
    });
  const res = await fetchOne(locale);
  if (res?.doc) return localizeHrefs(toLibraryDoc(res.doc) as Lib<T>, locale);
  if (!res || res.count === 0) {
    const local = (LOCAL_LIBRARY[type][locale] as readonly Lib<T>[]).find((d) => d.slug === slug);
    if (local)
      fallback(
        `${type}:${slug}:${locale}`,
        res ? "no documents of the type" : "Sanity unavailable",
      );
    return local ? localizeHrefs(local, locale) : null;
  }
  if (locale === DEFAULT_LOCALE) return null;
  const en = await fetchOne(DEFAULT_LOCALE);
  if (!en?.doc) return null;
  return localizeHrefs({ ...(toLibraryDoc(en.doc) as Lib<T>), translationPending: true }, locale);
}

export {
  COLLECTIONS,
  collectionOf,
  collectionOfHub,
  libraryPath,
  type CollectionDef,
} from "./collections";

export type * from "./schema";
