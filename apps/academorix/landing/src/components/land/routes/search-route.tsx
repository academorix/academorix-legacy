/**
 * The website's search (ACA-2482): `/search?q=…`, the target of the WebSite SearchAction of every
 * page (`websiteLd`, components/land/shell/root-shell.tsx).
 *
 * No endpoint and no build-time file: the index is built on the server, per request, from the
 * documents the pages themselves are drawn from (`getAll`: the dataset with the snapshot as its
 * fallback, held in Next's data cache), in the visited language, so a result says what its page
 * says. A build-time file would hold the snapshot's words, not the published ones.
 *
 * Indexed: every page, sport, solution, resource and legal document that search engines may index
 * and the site settings do not hide (careers while hidden); never the search page itself. Never
 * prerendered or cached (the answer depends on `?q=`) and kept out of search engines (a result list
 * is a copy of the site's own pages: the document's `seo.noIndex`).
 */
import { cleanSearchQuery, searchTerms } from "@academorix/domain";
import type { Metadata } from "next";
import { stegaClean } from "next-sanity";
import { notFound } from "next/navigation";

import { SiteSearch, type SiteSearchView } from "@/src/components/land/sections/flows/site-search";
import { isLocale, type Locale } from "@/src/functions/i18n/locale.function";
import {
  getAll,
  getPage,
  getSiteSettings,
  hiddenPaths,
  isHiddenPath,
  pathOf,
  type AnyDoc,
  type DocType,
  type SiteSearchSection,
} from "@/src/constants/marketing/content";
import {
  SEARCH_PATH,
  buildSearchIndex,
  searchWebsite,
  type SearchSource,
} from "@/src/functions/marketing/search.function";
import { docMetadata } from "@/src/functions/marketing/seo.function";

/** The document types the search reads, in the order ties are shown. */
const TYPES: readonly DocType[] = ["page", "solution", "sport", "resource", "legal"];

type LocaleParams = { params: Promise<{ locale: string }> };
type Params = LocaleParams & {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

/** The page document's one `siteSearch` section, or a 404 when the dataset has none yet. */
async function load(raw: string): Promise<{ locale: Locale; section: SiteSearchSection }> {
  if (!isLocale(raw)) notFound();
  const doc = await getPage("page", "search", raw);
  const section = doc?.sections.find((s): s is SiteSearchSection => s._type === "siteSearch");
  if (!section) notFound();
  return { locale: raw, section };
}

/** One document as the index reads it (the visual editor's hidden marks taken out). */
function sourceOf(doc: AnyDoc): SearchSource {
  const clean = stegaClean(doc);
  return {
    path: pathOf(clean),
    title: clean.seo.title || clean.title,
    description: clean.seo.description ?? "",
    sections: clean.sections,
    noIndex: Boolean(clean.seo.noIndex),
  };
}

/** Every document the visitor can reach in `locale`, as the index reads them. */
async function sources(locale: Locale): Promise<SearchSource[]> {
  const [settings, ...docs] = await Promise.all([
    getSiteSettings(locale),
    ...TYPES.map((t) => getAll(t, locale)),
  ]);
  const hidden = hiddenPaths(settings);
  return docs
    .flat()
    .map(sourceOf)
    .filter((s) => s.path !== SEARCH_PATH && !isHiddenPath(s.path, hidden));
}

/** The words of `?q=` (the first value), as the search reads them. */
const queryOf = (raw: string | string[] | undefined): string =>
  cleanSearchQuery(Array.isArray(raw) ? raw[0] : raw);

/** `/search` */
export function searchRoute() {
  return {
    async generateMetadata({ params }: LocaleParams): Promise<Metadata> {
      const { locale } = await params;
      if (!isLocale(locale)) notFound();
      const doc = await getPage("page", "search", locale);
      return doc ? docMetadata(doc, { locale }) : {};
    },
    async Page({ params, searchParams }: Params) {
      const { locale, section } = await load((await params).locale);
      const query = queryOf((await searchParams).q);
      let view: SiteSearchView = { kind: "form" };
      if (query && !searchTerms(query).length) view = { kind: "short", query };
      else if (query)
        view = {
          kind: "result",
          result: searchWebsite(buildSearchIndex(await sources(locale)), query),
        };
      return <SiteSearch locale={locale} section={section} view={view} />;
    },
  };
}
