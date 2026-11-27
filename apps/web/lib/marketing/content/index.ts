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
 * Locales: English is the base. Every other language reads the dataset's document in the locale
 * if there is one. Else: Arabic and Russian show the English document marked `translationPending`
 * (the page shows the notice); the twelve other languages show the English document translated by
 * their dictionary (`./dictionaries`, a static asset read on demand), strings it lacks staying in
 * English with no notice (the language is Beta). Every internal `href` is rewritten for the locale.
 *
 * `SANITY_DISABLED=1` (tests, offline builds) serves the local snapshot (`./local.ts`, drafted
 * into `./ar` / `./ru` by their dictionaries) instead — and never otherwise.
 *
 * One exception, for the 2026-11 redesign only (`REDESIGN DEFAULTS` below): until the dataset has
 * been re-seeded, three things the new design needs and the dataset cannot have yet come from
 * the snapshot, so the site never breaks on the order of "deploy" and "import":
 *   1. `siteSettings.land` (the redesign's chrome copy) when the dataset's document lacks it;
 *   2. the navigation, while the dataset's has no menu in the redesign's shape (`banners`);
 *   3. a document the redesign adds (`./docs/land`) that the dataset has no copy of.
 * Everything the dataset does have still comes from the dataset, with one guard (`./shape.ts`): a
 * dataset page-builder document (page, sport, solution, resource, legal) is used only when every
 * section type in it is one the landing can draw (`RENDERABLE_SECTION_TYPES`, generated from the
 * section registry), and, where the redesign has its own document of that slug, when it opens with
 * the same section type. A document still in the old shape (a home page of `personaHero`, a safety
 * page of `safetyTracker`) is served as the snapshot's document of the same type and slug, exactly
 * like a missing one (drafted into the other languages by the dictionaries), with one value-free
 * warning per slug. A document with no snapshot twin is used as is. Library documents carry no
 * sections and are not guarded. Remove the block and the guard once the seed is imported.
 *
 * Every read is tagged (`sanity`, `sanity:<type>`, `sanity:<type>:<slug>`) so the GROQ webhook
 * at `/api/revalidate` refreshes exactly what changed.
 */
import { cache } from "react";

import { sanityDisabled } from "@/lib/sanity/env";
import { sanityFetch } from "@/lib/sanity/fetch";
import { orSnapshot } from "@/lib/sanity/snapshot";
import { toDoc, toLibraryDoc, toNavigation, toSiteSettings } from "@/lib/sanity/normalize";
import { withHostingFlag } from "@/lib/marketing/hosting-flag";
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
import {
  DEFAULT_LOCALE,
  copyLocale,
  isAssetLocale,
  stripLocale,
  type Locale,
} from "@/lib/i18n/locale";
import { DEMO_HREF } from "@/lib/marketing/site";
import {
  getCatalogue,
  withCatalogue as withPrices,
  withPriceTokens,
} from "@/lib/website/catalogue";
import { gateSignupCtas } from "@/lib/website/signup-gate";
import { applyStatuses, getStatusMap, withAddOnStatuses } from "@/lib/website/status";
import { resolveRollout } from "@/lib/marketing/regions/rollout";

import { loadDictionary } from "./dictionaries";
import { dictionaryFor, draftDoc, isLegalDraft, translate, type Dictionary } from "./translate";
import { sortLibrary } from "./collections";
import { LAND_DOCS } from "./docs/land";
import { LOCAL_LIBRARY } from "./library";
import { LOCAL_DOCS, LOCAL_NAVIGATION, LOCAL_SITE_SETTINGS } from "./local";
import { isRenderableDoc, warnOldShape } from "./shape";
import type {
  AnyDoc,
  DocType,
  DocTypeMap,
  LibraryDoc,
  LibraryType,
  LibraryTypeMap,
  NavigationDoc,
  SiteSettingsDoc,
} from "./schema";

/**
 * What the website endpoints say over a document: the catalogue's price tables, the add-ons' chips
 * from the Ops status record (only `/pricing...` documents), then the price tokens and the regions'
 * opening dates (`{{opens:…}}`, ACA-2318) in its words (after translation, so a dictionary entry
 * carries the same token as its English key), and last the sign-up policy (ACA-2135): while sign-up
 * is by invitation only, "Start free trial" reads "Book a demo".
 */
async function withCatalogue<T>(doc: T, locale: Locale): Promise<T> {
  const priced = await withPriceTokens(await withAddOnStatuses(await withPrices(doc)), locale);
  return withSignupGate(await resolveRollout(priced, locale), locale);
}

/**
 * ACA-2135: `doc` with every sign-up call to action turned into "Book a demo" (in `locale`) while
 * the public catalogue says sign-up is by invitation only (the Ops setting `signup.inviteOnly`).
 * Unchanged when it is off or the endpoint did not answer. Runs after `localizeHrefs`.
 */
async function withSignupGate<T>(doc: T, locale: Locale): Promise<T> {
  const { catalogue } = await getCatalogue();
  if (catalogue?.signup?.inviteOnly !== true) return doc;
  return gateSignupCtas(doc, {
    inviteOnly: true,
    demo: {
      label: await draft("Book a demo", locale),
      href: localizeHrefs({ href: DEMO_HREF }, locale).href,
    },
  });
}

/* ---------------------------------------------------------------- REDESIGN DEFAULTS */

const LAND_BY_KEY = new Map(LAND_DOCS.map((d) => [`${d._type}:${d.slug}`, d]));

/** A document the redesign adds, from the snapshot (used only while the dataset has no copy). */
function landDoc<T extends DocType>(type: T, slug: string): DocTypeMap[T] | null {
  return (LAND_BY_KEY.get(`${type}:${slug}`) as DocTypeMap[T] | undefined) ?? null;
}

const LOCAL_BY_KEY = new Map<string, AnyDoc>(
  (Object.values(LOCAL_DOCS) as readonly (readonly AnyDoc[])[])
    .flat()
    .map((d) => [`${d._type}:${d.slug}`, d]),
);

/** True when `doc` is the snapshot's own object (a redesign default), not a dataset document. */
function isLandDefault(doc: AnyDoc): boolean {
  const key = `${doc._type}:${doc.slug}`;
  return LAND_BY_KEY.get(key) === doc || LOCAL_BY_KEY.get(key) === doc;
}

/**
 * The shape guard (`./shape.ts`): can the landing draw this dataset document? When it cannot and
 * the snapshot has a document of the same type and slug, say so once and answer `false`; the caller
 * serves the snapshot. With no snapshot twin the dataset document stays (nothing better exists).
 */
function drawable(doc: AnyDoc): boolean {
  const key = `${doc._type}:${doc.slug}`;
  if (isRenderableDoc(doc, doc._type, LAND_BY_KEY.get(key))) return true;
  if (!LOCAL_BY_KEY.has(key)) return true;
  warnOldShape(doc._type, doc.slug);
  return false;
}

/** The dataset document when it is drawable, else the snapshot document of the same type and slug. */
function guarded<T extends DocType>(doc: DocTypeMap[T]): DocTypeMap[T] {
  return drawable(doc) ? doc : (LOCAL_BY_KEY.get(`${doc._type}:${doc.slug}`) as DocTypeMap[T]);
}

/* ------------------------------------------------------------------------------------ */

async function getAllEn<T extends DocType>(type: T): Promise<DocTypeMap[T][]> {
  const local = () => [...(LOCAL_DOCS[type] as readonly DocTypeMap[T][])];
  if (sanityDisabled) return local();
  return orSnapshot(async () => {
    const res = await sanityFetch<DOCS_BY_TYPE_QUERY_RESULT>({
      query: DOCS_BY_TYPE_QUERY,
      params: { type, language: DEFAULT_LOCALE },
      tags: [`sanity:${type}`],
    });
    const docs = res.docs.map((d) => guarded<T>(toDoc(d) as DocTypeMap[T]));
    // Redesign default 3: documents the redesign adds that the dataset has no copy of yet.
    const have = new Set(docs.map((d) => d.slug));
    const added = LAND_DOCS.filter(
      (d): d is DocTypeMap[T] => d._type === type && !have.has(d.slug),
    );
    return [...docs, ...added];
  }, local);
}

function fetchDoc(type: DocType, slug: string, language: Locale) {
  return sanityFetch<DOC_BY_SLUG_QUERY_RESULT>({
    query: DOC_BY_SLUG_QUERY,
    params: { type, slug, language },
    tags: [`sanity:${type}`, `sanity:${type}:${slug}`],
  });
}

async function getPageEn<T extends DocType>(type: T, slug: string): Promise<DocTypeMap[T] | null> {
  const local = () =>
    (LOCAL_DOCS[type] as readonly DocTypeMap[T][]).find((d) => d.slug === slug) ?? null;
  if (sanityDisabled) return local();
  return orSnapshot(async () => {
    const res = await fetchDoc(type, slug, DEFAULT_LOCALE);
    // Redesign default 3 (see the header): a new document the dataset has no copy of yet.
    return res.doc ? guarded<T>(toDoc(res.doc) as DocTypeMap[T]) : landDoc(type, slug);
  }, local);
}

/**
 * The strings of a locale's dictionary (Arabic, Russian; empty elsewhere): the translation notice
 * reads its `legalTranslation` sentence here (`lib/marketing/translation-notice`). Read from the
 * static asset `loadDictionary` keeps once per isolate, never by importing the TypeScript
 * dictionaries into route code (ACA-2031). Unreadable: empty, and the sentence reads in English.
 */
export async function noticeStrings(locale: Locale): Promise<Readonly<Record<string, string>>> {
  if (locale !== "ar" && locale !== "ru") return {};
  return (await loadDictionary(locale))?.strings ?? {};
}

/**
 * The dictionary of a non-English locale, read from its static asset once per isolate (Arabic and
 * Russian too: imported, they were copied into every route chunk and pushed the Worker over
 * Cloudflare's 64 MiB limit, ACA-2031). `null` when English or unreadable: the content stays English.
 */
async function dictionaryOf(locale: Locale): Promise<Dictionary | null> {
  return loadDictionary(locale);
}

/** `value` translated into `locale` by its dictionary (English stays as it is). */
async function draft<T>(value: T, locale: Locale): Promise<T> {
  const dict = await dictionaryOf(locale);
  return dict ? translate(value, dict).value : value;
}

/**
 * An on-demand language's page from the English document: translated by the dictionary, strings
 * it lacks left in English without a notice. A legal document stays a draft (notice, `noindex`:
 * English prevails), as in Russian, unless its translation into the locale is final
 * (`translationFinal`, see `isLegalDraft`); a versioned one (v1.0) is then the full English text
 * (`dictionaryFor`).
 */
function draftSilently<D extends AnyDoc>(en: D, dict: Dictionary, locale: Locale): D {
  const { value } = translate(en, dictionaryFor(en, dict, locale));
  const legalDraft = isLegalDraft(en, locale);
  return {
    ...value,
    translationPending: legalDraft,
    seo: legalDraft ? { ...value.seo, noIndex: true } : value.seo,
  };
}

/**
 * The stand-in for an English document the dataset has no `locale` version of: for the twelve
 * on-demand languages the dictionary's translation of it; for Arabic and Russian the English
 * document marked pending (or, with Sanity disabled or a redesign default, the dictionary's draft of
 * it). An unreadable dictionary never yields unmarked English: the page is marked pending.
 */
async function untranslated<D extends AnyDoc>(en: D, locale: Locale): Promise<D> {
  if (isAssetLocale(locale)) {
    const dict = await loadDictionary(locale);
    return dict
      ? draftSilently(en, dict, locale)
      : { ...en, translationPending: true, englishFallback: true };
  }
  const dict = await loadDictionary(locale);
  // A redesign default is drafted by the dictionary, like the snapshot (it has no dataset copy).
  if (sanityDisabled || isLandDefault(en))
    return dict
      ? draftDoc(en, dict, locale).value
      : { ...en, translationPending: true, englishFallback: true };
  return { ...en, translationPending: true, englishFallback: true };
}

/** Every document of a type in `locale` (one per English document — every page exists in every locale). */
export async function getAll<T extends DocType>(
  type: T,
  locale: Locale = DEFAULT_LOCALE,
): Promise<DocTypeMap[T][]> {
  const en = await getAllEn(type);
  if (locale === DEFAULT_LOCALE)
    return Promise.all(en.map((doc) => withCatalogue(localizeHrefs(doc, locale), locale)));
  const translated = new Map<string, DocTypeMap[T]>();
  if (!sanityDisabled) {
    // No translated copies when Sanity is unreachable during the build: every document is then drafted from English.
    const res = await orSnapshot(
      () =>
        sanityFetch<DOCS_BY_TYPE_QUERY_RESULT>({
          query: DOCS_BY_TYPE_QUERY,
          params: { type, language: locale },
          tags: [`sanity:${type}`],
        }),
      () => ({ docs: [] }) as unknown as DOCS_BY_TYPE_QUERY_RESULT,
    );
    for (const d of res.docs) {
      const doc = toDoc(d) as DocTypeMap[T];
      // An old-shaped translation is dropped: the English document (or snapshot) is drafted instead.
      if (drawable(doc)) translated.set(d.slug, doc);
    }
  }
  return Promise.all(
    en.map(async (doc) =>
      withCatalogue(
        localizeHrefs(translated.get(doc.slug) ?? (await untranslated(doc, locale)), locale),
        locale,
      ),
    ),
  );
}

export async function getPage<T extends DocType>(
  type: T,
  slug: string,
  locale: Locale = DEFAULT_LOCALE,
): Promise<DocTypeMap[T] | null> {
  if (locale === DEFAULT_LOCALE) {
    const doc = await getPageEn(type, slug);
    return doc ? withCatalogue(localizeHrefs(doc, locale), locale) : null;
  }
  const [res, en] = await Promise.all([
    sanityDisabled
      ? undefined
      : orSnapshot(
          () => fetchDoc(type, slug, locale),
          () => undefined,
        ),
    getPageEn(type, slug),
  ]);
  const own = res?.doc ? (toDoc(res.doc) as DocTypeMap[T]) : null;
  if (own && drawable(own)) return withCatalogue(localizeHrefs(own, locale), locale);
  if (!en) return null;
  return withCatalogue(localizeHrefs(await untranslated(en, locale), locale), locale);
}

async function fetchNavigation(locale: Locale): Promise<NavigationDoc> {
  if (sanityDisabled) return draft(LOCAL_NAVIGATION, locale);
  const nav = await orSnapshot(
    () => readNavigation(locale),
    () => draft(LOCAL_NAVIGATION, locale),
  );
  // ACA-2360: until the dataset carries the phone footer, it is the snapshot's.
  return nav.phoneFooter
    ? nav
    : { ...nav, phoneFooter: (await draft(LOCAL_NAVIGATION, locale)).phoneFooter };
}

async function readNavigation(locale: Locale): Promise<NavigationDoc> {
  const fetchNav = (language: Locale) =>
    sanityFetch<NAVIGATION_QUERY_RESULT>({
      query: NAVIGATION_QUERY,
      params: { language },
      tags: ["sanity:navigation"],
    });
  const own = locale === DEFAULT_LOCALE ? null : await fetchNav(locale);
  const nav = own ?? (await fetchNav(DEFAULT_LOCALE));
  if (!nav) throw new Error("[content] Sanity has no navigation document.");
  // An on-demand language has no dataset navigation: the English one, translated by its dictionary.
  const doc =
    !own && isAssetLocale(locale) ? await draft(toNavigation(nav), locale) : toNavigation(nav);
  // Redesign default 2: the new header needs menus in the redesign's shape.
  return doc.menus.some((m) => m.banners?.length) ? doc : draft(LOCAL_NAVIGATION, locale);
}

export async function getNavigation(locale: Locale = DEFAULT_LOCALE): Promise<NavigationDoc> {
  const [nav, settings, chips] = await Promise.all([
    fetchNavigation(locale),
    getSiteSettings(locale),
    getStatusMap(),
  ]);
  // The product bars' Live / Beta / Coming chips follow the website endpoint when it answers.
  const chipped = applyStatuses(nav, chips, settings.land?.status.invitation);
  return withSignupGate(
    withoutPaths(localizeHrefs(chipped, locale), hiddenPaths(settings)),
    locale,
  );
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
    phoneFooter: nav.phoneFooter && {
      ...nav.phoneFooter,
      groups: nav.phoneFooter.groups.map((g) => ({
        ...g,
        items: keep(g.items),
        more: keep(g.more),
      })),
    },
  };
}

/** Site-wide copy for `locale`. Cached per request: every section and the chrome read it. */
export const getSiteSettings = cache(
  async (locale: Locale = DEFAULT_LOCALE): Promise<SiteSettingsDoc> => {
    const local = async () => localizeHrefs(await draft(LOCAL_SITE_SETTINGS, locale), locale);
    if (sanityDisabled) return local();
    return orSnapshot(() => readSiteSettings(locale), local);
  },
);

async function readSiteSettings(locale: Locale): Promise<SiteSettingsDoc> {
  const fetchSettings = (language: Locale) =>
    sanityFetch<SITE_SETTINGS_QUERY_RESULT>({
      query: SITE_SETTINGS_QUERY,
      params: { language },
      tags: ["sanity:siteSettings"],
    });
  const own = locale === DEFAULT_LOCALE ? null : await fetchSettings(locale);
  const res = own ?? (await fetchSettings(DEFAULT_LOCALE));
  if (!res) throw new Error("[content] Sanity has no siteSettings document.");
  // An on-demand language has no dataset settings: the English ones, translated by its dictionary.
  const settings =
    !own && isAssetLocale(locale) ? await draft(toSiteSettings(res), locale) : toSiteSettings(res);
  // Redesign default 1: the redesign's chrome copy, until the dataset's document has it.
  if (!settings.land) settings.land = (await draft(LOCAL_SITE_SETTINGS, locale)).land;
  // Redesign default 1c: the hosting flag's name (ACA-2108), until the dataset's `land` has it: the
  // snapshot's "Flag of Qatar" in this language, from the i18n catalogue (ACA-2137).
  if (!settings.land.hostingFlag?.trim())
    settings.land = withHostingFlag(settings.land, (await draft(LOCAL_SITE_SETTINGS, locale)).land);
  // Redesign default 1b: the language control's words (ACA-2285), until the dataset's document has them.
  if (!settings.preferences.languageSearch) {
    const local = (await draft(LOCAL_SITE_SETTINGS, locale)).preferences;
    settings.preferences = { ...local, ...settings.preferences };
  }
  return localizeHrefs(settings, locale);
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
 * An English library document standing in for `locale`: marked pending and `englishFallback`
 * (notice, `noindex`). In an on-demand language its short fields (title, summary, labels) are
 * translated by the dictionary; the article text stays English until a translation of it exists.
 */
async function libraryStandIn<D extends LibraryDoc>(en: D, locale: Locale): Promise<D> {
  const dict = isAssetLocale(locale) ? await loadDictionary(locale) : null;
  const doc = dict ? translate(en, dict).value : en;
  return { ...doc, translationPending: true, englishFallback: true };
}

/**
 * Every published library document of a type in `locale`, in display order. Library documents
 * are translated as whole documents: none in this locale yet → the English ones, marked pending.
 */
export async function getLibrary<T extends LibraryType>(
  type: T,
  locale: Locale = DEFAULT_LOCALE,
): Promise<Lib<T>[]> {
  const local = async () =>
    isAssetLocale(locale)
      ? await Promise.all(
          (LOCAL_LIBRARY[type].en as readonly Lib<T>[]).map((d) => libraryStandIn(d, locale)),
        )
      : [...(LOCAL_LIBRARY[type][copyLocale(locale)] as readonly Lib<T>[])];
  const docs: Lib<T>[] = sanityDisabled
    ? await local()
    : await orSnapshot(async () => {
        const own = await fetchLibrary(type, locale);
        if (own.length > 0 || locale === DEFAULT_LOCALE) return own;
        return Promise.all(
          (await fetchLibrary(type, DEFAULT_LOCALE)).map((d) => libraryStandIn(d, locale)),
        );
      }, local);
  return sortLibrary<T>(docs).map((d) => localizeHrefs(d, locale));
}

/** One library document by slug, or `null` (a real 404). */
export async function getLibraryEntry<T extends LibraryType>(
  type: T,
  slug: string,
  locale: Locale = DEFAULT_LOCALE,
): Promise<Lib<T> | null> {
  const local = async () => {
    if (isAssetLocale(locale)) {
      const en = (LOCAL_LIBRARY[type].en as readonly Lib<T>[]).find((d) => d.slug === slug);
      return en ? localizeHrefs(await libraryStandIn(en, locale), locale) : null;
    }
    const found = (LOCAL_LIBRARY[type][copyLocale(locale)] as readonly Lib<T>[]).find(
      (d) => d.slug === slug,
    );
    return found ? localizeHrefs(found, locale) : null;
  };
  if (sanityDisabled) return local();
  const fetchOne = (language: Locale) =>
    sanityFetch<LIBRARY_BY_SLUG_QUERY_RESULT>({
      query: LIBRARY_BY_SLUG_QUERY,
      params: { type, slug, language },
      tags: [`sanity:${type}`, `sanity:${type}:${slug}`],
    });
  return orSnapshot(async () => {
    const res = await fetchOne(locale);
    if (res.doc) return localizeHrefs(toLibraryDoc(res.doc) as Lib<T>, locale);
    if (locale === DEFAULT_LOCALE) return null;
    const en = await fetchOne(DEFAULT_LOCALE);
    if (!en.doc) return null;
    return localizeHrefs(await libraryStandIn(toLibraryDoc(en.doc) as Lib<T>, locale), locale);
  }, local);
}

export {
  COLLECTIONS,
  collectionOf,
  collectionOfHub,
  libraryPath,
  type CollectionDef,
} from "./collections";

export type * from "./schema";
