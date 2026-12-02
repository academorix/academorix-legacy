import type { MetadataRoute } from "next";

import {
  ASSET_LOCALES,
  LOCALES,
  PRERENDERED_LOCALES,
  localePath,
  type Locale,
} from "@/src/functions/i18n/locale.function";
import {
  COLLECTIONS,
  getAll,
  getLibrary,
  getSiteSettings,
  hiddenPaths,
  isHiddenPath,
  libraryPath,
  pathOf,
  type AnyDoc,
  type DocType,
  type LibraryDoc,
  type PostDoc,
} from "@/src/constants/marketing/content";
import {
  collectionOfHub,
  hubMode,
  itemsOf,
} from "@/src/constants/marketing/content/collections.constant";
import { FACTS_DRAFT_LOCALES, FACTS_PATH } from "@/src/functions/marketing/facts-labels.function";
import { indexableLocales, lastModifiedOf } from "@/src/functions/marketing/indexing.function";
import { languageAlternates } from "@/src/functions/marketing/seo.function";
import { absoluteUrl } from "@/src/functions/marketing/site.function";
import { isListablePath } from "@/src/functions/marketing/sitemap-rules.function";

const DOC_TYPES: readonly DocType[] = ["page", "sport", "solution", "resource", "legal"];

/** One page of the site: its English path and its document in each locale that has one. */
interface Entry {
  path: string;
  docs: Partial<Record<Locale, AnyDoc | LibraryDoc>>;
  changeFrequency: "weekly" | "monthly";
  priority: number;
  /** A resource-library document: the on-demand languages stand in English for these (noindex). */
  library?: boolean;
}

/**
 * Every indexable page, once per locale it is indexable in (`src/functions/marketing/indexing.function.ts`), each
 * The `/resources/<hub>` addresses that are not a page: a type below six published items is a shelf
 * on `/resources` and its address redirects there (`hubMode`, decided from the published items, as
 * the route does). The dataset's hub document may not say `noindex` (the snapshot does, a dataset
 * not re-seeded does not), so the sitemap decides from the items, never from that flag.
 */
async function redirectingHubs(): Promise<Set<string>> {
  const out = new Set<string>();
  for (const def of Object.values(COLLECTIONS)) {
    const collection = collectionOfHub(def.hub);
    if (!collection) continue;
    const docs = await getLibrary(def.type, "en");
    if (hubMode(collection, itemsOf(collection, docs).length) !== "index")
      out.add(`/resources/${def.hub}`);
  }
  return out;
}

/**
 * entry listing those locales as alternates (hreflang in the sitemap):
 *
 *   - a page that stands in English in /ar or /ru is listed in English only (audit L2);
 *   - legal documents are listed in English only: their translations are drafts (L3);
 *   - `lastmod` is the document's own date in that locale; an undated document has none (L4);
 *   - an address that redirects (a moved or withdrawn page, a hub that is a shelf), a token page and
 *     a team-only page are never listed, whatever the dataset holds (`isListablePath`, Search
 *     Console coverage, ACA-2874): a sitemap entry that redirects is "Page with redirect" there.
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const settings = await getSiteSettings();
  // Pages switched off in siteSettings (Careers while `careersVisible` is false) are left out.
  const hidden = hiddenPaths(settings);
  const shelves = await redirectingHubs();
  const entries = new Map<string, Entry>();
  const add = (
    locale: Locale,
    path: string,
    doc: AnyDoc | LibraryDoc,
    rest: Omit<Entry, "path" | "docs">,
  ) => {
    const entry = entries.get(path) ?? { path, docs: {}, ...rest };
    entry.docs[locale] = doc;
    entries.set(path, entry);
  };

  for (const locale of PRERENDERED_LOCALES) {
    const docs = (await Promise.all(DOC_TYPES.map((t) => getAll(t, locale)))).flat() as AnyDoc[];
    for (const d of docs) {
      const path = pathOf(d);
      if (isHiddenPath(path, hidden) || !isListablePath(path) || shelves.has(path)) continue;
      add(locale, path, d, {
        changeFrequency: "weekly",
        priority: path === "/" ? 1 : d._type === "page" ? 0.8 : 0.6,
      });
    }
    // Resource-library documents with their own page (the changelog is one timeline page).
    for (const def of Object.values(COLLECTIONS)) {
      if (!def.detail) continue;
      for (const d of (await getLibrary(def.type, locale)) as LibraryDoc[]) {
        if (def.kind && (d as PostDoc).kind !== def.kind) continue;
        if (!isListablePath(libraryPath(d))) continue;
        add(locale, libraryPath(d), d, {
          changeFrequency: "monthly",
          priority: 0.5,
          library: true,
        });
      }
    }
  }

  // The twelve on-demand languages have each page translated from their dictionary, so a page is
  // listed in them whenever its English document is (`indexableLocales` drops legal documents, whose
  // translations are drafts). Their documents are not read one by one: the English one stands for
  // them (its date, its indexing). Library documents are English stand-ins there: not listed.
  for (const entry of entries.values()) {
    const en = entry.docs.en;
    if (!en || entry.library) continue;
    for (const locale of ASSET_LOCALES) entry.docs[locale] = en;
  }

  // The facts page (`/about/facts`) is built from the documents above, not a document itself:
  // listed in the locales whose headings are final, without a date of its own.
  const factsLocales = LOCALES.filter((l) => !FACTS_DRAFT_LOCALES.includes(l));
  const factsEntries = factsLocales.map((locale) => ({
    url: absoluteUrl(localePath(FACTS_PATH, locale)),
    changeFrequency: "monthly" as const,
    priority: locale === "en" ? 0.6 : 0.5,
    alternates: { languages: languageAlternates(FACTS_PATH, factsLocales) },
  }));

  const docEntries = [...entries.values()].flatMap((e) => {
    const locales = indexableLocales(e.docs, LOCALES);
    const languages = languageAlternates(e.path, locales);
    return locales.map((locale) => {
      const lastModified = lastModifiedOf(e.docs[locale]!);
      return {
        url: absoluteUrl(localePath(e.path, locale)),
        ...(lastModified ? { lastModified } : {}),
        changeFrequency: e.changeFrequency,
        priority: locale === "en" ? e.priority : Math.round(e.priority * 0.9 * 10) / 10,
        alternates: { languages },
      };
    });
  });
  return [...docEntries, ...factsEntries];
}
