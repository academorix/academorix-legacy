/**
 * How the resource library maps onto the site: which hub (`/resources/<hub>`) lists which
 * document type, and where each document is served. Routing facts only — no copy.
 *
 * Resources have no thin pages (PAGE-TYPES section 6, owner direction 15 Nov 2026):
 *
 * - one hub, `/resources`;
 * - a type (articles, playbooks, templates, what's new) has its own index page only from
 *   `OWN_INDEX_MIN_ITEMS` published items; below that its items are a shelf on the hub
 *   (`/resources#<hub>`) and its index address redirects there (`hubMode`, decided from the
 *   content when the site is built);
 * - case studies and webinars are withdrawn until real content exists: no page, no link, their
 *   addresses redirect permanently to `/resources` (next.config.mjs); the documents stay in the
 *   content model;
 * - help articles live in the Help Centre (apps/academorix/docs, `HELP_CENTRE_URL`): `/resources/help` and
 *   its entries redirect there.
 *
 * `scripts/__tests__/resources-index.test.mjs` pins these rules.
 */
import type { LibraryCollection, LibraryDoc, LibraryType, LibraryTypeMap, PostDoc } from "./schema";

/** The public Help Centre (apps/academorix/docs; `SITE_URL` in apps/academorix/docs/src/functions/site.function.ts). */
export const HELP_CENTRE_URL = "https://help.academorix.com";

/**
 * The languages the Help Centre serves (`i18n.languages` in apps/academorix/docs/src/functions/i18n.function.ts). It has no
 * other language prefix: `help.academorix.com/hi/...` is read as an English path and answers 404
 * (Search Console coverage, ACA-2874).
 */
export const HELP_CENTRE_LANGUAGES = ["en", "ar", "ru"] as const;

/** The Help Centre language for a site language: its own when the Help Centre has it, else English. */
export function helpCentreLanguage(locale: string): (typeof HELP_CENTRE_LANGUAGES)[number] {
  return HELP_CENTRE_LANGUAGES.find((l) => l === locale) ?? "en";
}

/** A type of the library gets its own index page from this many published items. */
export const OWN_INDEX_MIN_ITEMS = 6;

/** Collections taken off the site until real content exists (their documents stay). */
export const WITHDRAWN_COLLECTIONS: readonly LibraryCollection[] = ["caseStudies", "webinars"];

/**
 * How a collection appears on the site:
 * - `index`: its own index page, `/resources/<hub>`;
 * - `shelf`: its items listed on `/resources` (anchor `#<hub>`), the index address redirects there;
 * - `withdrawn`: nowhere; every address redirects to `/resources`;
 * - `helpCentre`: served by the Help Centre; every address redirects there.
 */
export type HubMode = "index" | "shelf" | "withdrawn" | "helpCentre";

/** The one rule: how a collection with `count` published items is served. */
export function hubMode(collection: LibraryCollection, count: number): HubMode {
  if (WITHDRAWN_COLLECTIONS.includes(collection)) return "withdrawn";
  if (collection === "help") return "helpCentre";
  return count >= OWN_INDEX_MIN_ITEMS ? "index" : "shelf";
}

/** Where a collection is listed, from its mode: its index page, its shelf, the hub or the Help Centre. */
export function hubHref(collection: LibraryCollection, count: number): string {
  const hub = COLLECTIONS[collection].hub;
  switch (hubMode(collection, count)) {
    case "index":
      return `/resources/${hub}`;
    case "shelf":
      return `/resources#${hub}`;
    case "withdrawn":
      return "/resources";
    case "helpCentre":
      return HELP_CENTRE_URL;
  }
}

/** The documents of `docs` (all of the collection's type) that belong to the collection. */
export function itemsOf<D extends LibraryDoc>(
  collection: LibraryCollection,
  docs: readonly D[],
): D[] {
  const kind = COLLECTIONS[collection].kind;
  return docs.filter((d) => !kind || (d as unknown as PostDoc).kind === kind);
}

export interface CollectionDef {
  /** The resource hub slug: `/resources/<hub>`. */
  hub: string;
  type: LibraryType;
  /** For `post`: blog or guide. */
  kind?: "blog" | "guide";
  /**
   * Whether each document has its own page on this site: not the changelog (one timeline), and
   * not a withdrawn collection or the help articles (their addresses redirect, see above). The
   * sitemap, the share images and the entry route serve only these.
   */
  detail: boolean;
}

export const COLLECTIONS: Record<LibraryCollection, CollectionDef> = {
  blog: { hub: "blog", type: "post", kind: "blog", detail: true },
  guides: { hub: "guides", type: "post", kind: "guide", detail: true },
  caseStudies: { hub: "case-studies", type: "caseStudy", detail: false },
  templates: { hub: "templates", type: "template", detail: true },
  webinars: { hub: "webinars", type: "webinar", detail: false },
  help: { hub: "help", type: "helpArticle", detail: false },
  changelog: { hub: "changelog", type: "changelogEntry", detail: false },
};

export function collectionOfHub(hub: string): LibraryCollection | undefined {
  return (Object.keys(COLLECTIONS) as LibraryCollection[]).find((c) => COLLECTIONS[c].hub === hub);
}

export function collectionOf(doc: LibraryDoc): LibraryCollection {
  switch (doc._type) {
    case "post":
      return doc.kind === "guide" ? "guides" : "blog";
    case "caseStudy":
      return "caseStudies";
    case "template":
      return "templates";
    case "webinar":
      return "webinars";
    case "helpArticle":
      return "help";
    case "changelogEntry":
      return "changelog";
  }
}

/**
 * Public path of a library document: its own page; a changelog entry is an anchor on the
 * timeline; a withdrawn document has no page (the hub) and a help article is in the Help Centre.
 */
export function libraryPath(doc: LibraryDoc): string {
  const collection = collectionOf(doc);
  const c = COLLECTIONS[collection];
  if (c.detail) return `/resources/${c.hub}/${doc.slug}`;
  if (WITHDRAWN_COLLECTIONS.includes(collection)) return "/resources";
  if (collection === "help") return HELP_CENTRE_URL;
  return `/resources/${c.hub}#${doc.slug}`;
}

const desc = (a = "", b = "") => b.localeCompare(a);

/** Display order: newest first for dated types, upcoming webinars first, help by category. */
export function sortLibrary<T extends LibraryType>(docs: LibraryTypeMap[T][]): LibraryTypeMap[T][] {
  const byKey = (d: LibraryDoc): string => {
    switch (d._type) {
      case "post":
        return d.publishedAt;
      case "caseStudy":
        return d.publishedAt ?? "";
      case "changelogEntry":
        // Same day: `YYYY.MM.DD.n` after `YYYY.MM.DD` (n zero-padded, so .10 sorts after .9).
        return `${d.date}.${(d.version.split(".")[3] ?? "0").padStart(4, "0")}`;
      case "webinar":
        // Upcoming before recorded; undated (TBC) upcoming after dated upcoming.
        return `${d.status === "upcoming" ? "1" : "0"}${d.date ?? ""}`;
      case "template":
      case "helpArticle":
        return d.updated;
    }
  };
  // Stable: equal keys keep the dataset's (creation) order.
  return docs
    .map((d, i) => ({ d, i }))
    .sort((a, b) => desc(byKey(a.d), byKey(b.d)) || a.i - b.i)
    .map((x) => x.d);
}
