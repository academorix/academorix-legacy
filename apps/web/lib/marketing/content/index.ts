/**
 * The one content loader. Pages call `getPage` / `getAll` / `getNavigation` /
 * `getSiteSettings` and nothing else — every word the landing renders comes through here.
 *
 * Sanity (project 8h1qe8ww, dataset production) is the **only** content source, via GROQ in
 * `lib/sanity/queries.ts`. There is no per-type, per-slug or per-field fallback: a type with no
 * documents lists nothing, a missing slug is a 404, a missing navigation or site settings
 * document fails the build, and an unreachable Sanity throws (the build fails; at runtime Next
 * keeps the last good page).
 *
 * Locales: English is the base. Arabic and Russian read the dataset's document in the locale,
 * else the English document marked `translationPending` (the page shows the notice). Every
 * internal `href` is rewritten for the locale.
 *
 * `SANITY_DISABLED=1` (tests, offline builds) serves the local snapshot (`./local.ts`, drafted
 * into `./ar` / `./ru` by their dictionaries) instead — and never otherwise.
 *
 * Every read is tagged (`sanity`, `sanity:<type>`, `sanity:<type>:<slug>`) so the GROQ webhook
 * at `/api/revalidate` refreshes exactly what changed.
 */
import { cache } from "react";

import { sanityDisabled } from "@/lib/sanity/env";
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

async function getAllEn<T extends DocType>(type: T): Promise<DocTypeMap[T][]> {
  if (sanityDisabled) return [...(LOCAL_DOCS[type] as readonly DocTypeMap[T][])];
  const res = await sanityFetch<DOCS_BY_TYPE_QUERY_RESULT>({
    query: DOCS_BY_TYPE_QUERY,
    params: { type, language: DEFAULT_LOCALE },
    tags: [`sanity:${type}`],
  });
  return res.docs.map((d) => toDoc(d) as DocTypeMap[T]);
}

function fetchDoc(type: DocType, slug: string, language: Locale) {
  return sanityFetch<DOC_BY_SLUG_QUERY_RESULT>({
    query: DOC_BY_SLUG_QUERY,
    params: { type, slug, language },
    tags: [`sanity:${type}`, `sanity:${type}:${slug}`],
  });
}

async function getPageEn<T extends DocType>(type: T, slug: string): Promise<DocTypeMap[T] | null> {
  if (sanityDisabled)
    return (LOCAL_DOCS[type] as readonly DocTypeMap[T][]).find((d) => d.slug === slug) ?? null;
  const res = await fetchDoc(type, slug, DEFAULT_LOCALE);
  return res.doc ? (toDoc(res.doc) as DocTypeMap[T]) : null;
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
 * The stand-in for an English document the dataset has no `locale` version of: the English
 * document marked pending — or, with Sanity disabled, the dictionary's draft of it.
 */
function untranslated<D extends AnyDoc>(en: D, locale: Locale): D {
  const dict = DICTIONARIES[locale];
  if (sanityDisabled) return dict ? draftDoc(en, dict).value : en;
  return { ...en, translationPending: true };
}

/** Every document of a type in `locale` (one per English document — every page exists in every locale). */
export async function getAll<T extends DocType>(
  type: T,
  locale: Locale = DEFAULT_LOCALE,
): Promise<DocTypeMap[T][]> {
  const en = await getAllEn(type);
  if (locale === DEFAULT_LOCALE) return en.map((doc) => localizeHrefs(doc, locale));
  const translated = new Map<string, DocTypeMap[T]>();
  if (!sanityDisabled) {
    const res = await sanityFetch<DOCS_BY_TYPE_QUERY_RESULT>({
      query: DOCS_BY_TYPE_QUERY,
      params: { type, language: locale },
      tags: [`sanity:${type}`],
    });
    for (const d of res.docs) translated.set(d.slug, toDoc(d) as DocTypeMap[T]);
  }
  return en.map((doc) =>
    localizeHrefs(translated.get(doc.slug) ?? untranslated(doc, locale), locale),
  );
}

export async function getPage<T extends DocType>(
  type: T,
  slug: string,
  locale: Locale = DEFAULT_LOCALE,
): Promise<DocTypeMap[T] | null> {
  const hidden = await getHiddenPaths(locale);
  if (locale === DEFAULT_LOCALE) {
    const doc = await getPageEn(type, slug);
    return doc ? withoutLinksTo(localizeHrefs(doc, locale), hidden) : null;
  }
  const [res, en] = await Promise.all([
    sanityDisabled ? undefined : fetchDoc(type, slug, locale),
    getPageEn(type, slug),
  ]);
  if (res?.doc)
    return withoutLinksTo(localizeHrefs(toDoc(res.doc) as DocTypeMap[T], locale), hidden);
  if (!en) return null;
  return withoutLinksTo(localizeHrefs(untranslated(en, locale), locale), hidden);
}

async function fetchNavigation(locale: Locale): Promise<NavigationDoc> {
  if (sanityDisabled) return draft(LOCAL_NAVIGATION, locale);
  const fetchNav = (language: Locale) =>
    sanityFetch<NAVIGATION_QUERY_RESULT>({
      query: NAVIGATION_QUERY,
      params: { language },
      tags: ["sanity:navigation"],
    });
  const own = locale === DEFAULT_LOCALE ? null : await fetchNav(locale);
  const nav = own ?? (await fetchNav(DEFAULT_LOCALE));
  if (!nav) throw new Error("[content] Sanity has no navigation document.");
  return toNavigation(nav);
}

export async function getNavigation(locale: Locale = DEFAULT_LOCALE): Promise<NavigationDoc> {
  const [nav, hidden] = await Promise.all([fetchNavigation(locale), getHiddenPaths(locale)]);
  return withoutPaths(localizeHrefs(nav, locale), hidden);
}

/**
 * Pages switched off in `siteSettings` (today: Careers, while `careersVisible` is false). Their
 * links leave the menus and the footer, the sitemap skips them and the route redirects.
 */
export function hiddenPaths(settings: Pick<SiteSettingsDoc, "careersVisible">): string[] {
  return settings.careersVisible ? [] : ["/careers"];
}

/**
 * Every path whose links are hidden in `locale`: `hiddenPaths`, plus the Case studies hub while
 * no case study is published (a hub that only says "none yet" isn't linked from the menus, the
 * footer, the Resources page or the sitemap; its URL still answers).
 */
export const getHiddenPaths = cache(async (locale: Locale = DEFAULT_LOCALE): Promise<string[]> => {
  const [settings, caseStudies] = await Promise.all([
    getSiteSettings(locale),
    getLibrary("caseStudy", DEFAULT_LOCALE),
  ]);
  return [...hiddenPaths(settings), ...(caseStudies.length ? [] : ["/resources/case-studies"])];
});

/** `value` without the array items (link-grid cards, CTAs, menu links) that point at `paths`. */
export function withoutLinksTo<T>(value: T, paths: readonly string[]): T {
  if (!paths.length) return value;
  const walk = (v: unknown): unknown => {
    if (Array.isArray(v))
      return v
        .filter(
          (item) =>
            !(
              item &&
              typeof item === "object" &&
              typeof (item as { href?: unknown }).href === "string" &&
              isHiddenPath((item as { href: string }).href, paths)
            ),
        )
        .map(walk);
    if (v && typeof v === "object")
      return Object.fromEntries(Object.entries(v).map(([k, c]) => [k, walk(c)]));
    return v;
  };
  return walk(value) as T;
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

/** Site-wide copy for `locale`. Cached per request: every section and the chrome read it. */
export const getSiteSettings = cache(
  async (locale: Locale = DEFAULT_LOCALE): Promise<SiteSettingsDoc> => {
    if (sanityDisabled) return localizeHrefs(draft(LOCAL_SITE_SETTINGS, locale), locale);
    const fetchSettings = (language: Locale) =>
      sanityFetch<SITE_SETTINGS_QUERY_RESULT>({
        query: SITE_SETTINGS_QUERY,
        params: { language },
        tags: ["sanity:siteSettings"],
      });
    const own = locale === DEFAULT_LOCALE ? null : await fetchSettings(locale);
    const res = own ?? (await fetchSettings(DEFAULT_LOCALE));
    if (!res) throw new Error("[content] Sanity has no siteSettings document.");
    return localizeHrefs(toSiteSettings(res), locale);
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
  return res.docs.map((d) => toLibraryDoc(d) as Lib<T>);
}

/**
 * Every published library document of a type in `locale`, in display order. Library documents
 * are translated as whole documents: none in this locale yet → the English ones, marked pending.
 */
export async function getLibrary<T extends LibraryType>(
  type: T,
  locale: Locale = DEFAULT_LOCALE,
): Promise<Lib<T>[]> {
  let docs: Lib<T>[];
  if (sanityDisabled) {
    docs = [...(LOCAL_LIBRARY[type][locale] as readonly Lib<T>[])];
  } else {
    docs = await fetchLibrary(type, locale);
    if (docs.length === 0 && locale !== DEFAULT_LOCALE)
      docs = (await fetchLibrary(type, DEFAULT_LOCALE)).map((d) => ({
        ...d,
        translationPending: true,
      }));
  }
  return sortLibrary<T>(docs).map((d) => localizeHrefs(d, locale));
}

/** One library document by slug, or `null` (a real 404). */
export async function getLibraryEntry<T extends LibraryType>(
  type: T,
  slug: string,
  locale: Locale = DEFAULT_LOCALE,
): Promise<Lib<T> | null> {
  if (sanityDisabled) {
    const local = (LOCAL_LIBRARY[type][locale] as readonly Lib<T>[]).find((d) => d.slug === slug);
    return local ? localizeHrefs(local, locale) : null;
  }
  const fetchOne = (language: Locale) =>
    sanityFetch<LIBRARY_BY_SLUG_QUERY_RESULT>({
      query: LIBRARY_BY_SLUG_QUERY,
      params: { type, slug, language },
      tags: [`sanity:${type}`, `sanity:${type}:${slug}`],
    });
  const res = await fetchOne(locale);
  if (res.doc) return localizeHrefs(toLibraryDoc(res.doc) as Lib<T>, locale);
  if (locale === DEFAULT_LOCALE) return null;
  const en = await fetchOne(DEFAULT_LOCALE);
  if (!en.doc) return null;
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
