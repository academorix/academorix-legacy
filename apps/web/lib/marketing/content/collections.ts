/**
 * How the resource library maps onto the site: which hub (`/resources/<hub>`) lists which
 * document type, and where each document is served. Routing facts only — no copy.
 */
import type { LibraryCollection, LibraryDoc, LibraryType, LibraryTypeMap } from "./schema";

export interface CollectionDef {
  /** The resource hub slug: `/resources/<hub>`. */
  hub: string;
  type: LibraryType;
  /** For `post`: blog or guide. */
  kind?: "blog" | "guide";
  /** Whether each document has its own page (the changelog is one timeline). */
  detail: boolean;
}

export const COLLECTIONS: Record<LibraryCollection, CollectionDef> = {
  blog: { hub: "blog", type: "post", kind: "blog", detail: true },
  guides: { hub: "guides", type: "post", kind: "guide", detail: true },
  caseStudies: { hub: "case-studies", type: "caseStudy", detail: true },
  templates: { hub: "templates", type: "template", detail: true },
  webinars: { hub: "webinars", type: "webinar", detail: true },
  help: { hub: "help", type: "helpArticle", detail: true },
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

/** Public path of a library document (a changelog entry is an anchor on the timeline). */
export function libraryPath(doc: LibraryDoc): string {
  const c = COLLECTIONS[collectionOf(doc)];
  return c.detail ? `/resources/${c.hub}/${doc.slug}` : `/resources/${c.hub}#${doc.slug}`;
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
        return d.date;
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
