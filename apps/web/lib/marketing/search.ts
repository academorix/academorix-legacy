/**
 * The website's own search (ACA-2482): `/search?q=` on academorix.com, the target of the WebSite
 * SearchAction (`websiteLd`, components/land/shell/root-shell.tsx).
 *
 * No endpoint: the index is built on the server from the documents the content loader already
 * serves the pages from (`getAll`, Sanity with the snapshot as its fallback, held in Next's data
 * cache), so a result always says what the page says in the visited language. A build-time file
 * would hold the snapshot's words, not the live ones, so it was not chosen.
 *
 * Pure and dependency-light (the folding and the extract are the academy sites' own rules from
 * `@academorix/domain`, so both searches read words the same way): `scripts/site-search.test.mjs`
 * runs it over the English snapshot.
 *
 * What is read per document: its title, its search description and the words of its sections,
 * never a link, an id, a key, a picture or its alt text, an icon or a setting. A document closed to
 * search engines (`seo.noIndex`) or hidden by the site settings is not in the index.
 */
import {
  SITE_SEARCH_LIMITS,
  cleanSearchQuery,
  foldSearchText,
  searchSnippet,
  searchTerms,
} from "@academorix/domain";

/** The search page's path (the language prefix is added per visit): the SearchAction's target. */
export const SEARCH_PATH = "/search";

/** One document as the index reads it. */
export interface SearchSource {
  /** The public path without a language prefix (`/pricing`, `/sports/football`). */
  path: string;
  title: string;
  description: string;
  sections: readonly unknown[];
  noIndex?: boolean;
}

/** One page that matched. */
export interface WebSearchHit {
  path: string;
  title: string;
  snippet: string;
}

export interface WebSearchResult {
  /** The query as it was read. */
  query: string;
  hits: WebSearchHit[];
  /** Pages that matched before the cut to `SITE_SEARCH_LIMITS.results`. */
  total: number;
}

/** One indexed page: its words split by weight, folded once. */
export interface SearchEntry {
  path: string;
  title: string;
  description: string;
  headings: string[];
  bodies: string[];
  folded: { text: string; weight: number }[];
}

/** Keys whose value is never words a visitor reads as text. */
const SKIP = new Set([
  "_type",
  "_key",
  "_id",
  "_ref",
  "anchor",
  "href",
  "url",
  "src",
  "slug",
  "path",
  "icon",
  "pictogram",
  "variant",
  "tone",
  "look",
  "image",
  "images",
  "photo",
  "photos",
  "shot",
  "shots",
  "alt",
  "id",
  "kind",
  "status",
  "theme",
  "sport",
  "asset",
  "email",
  "phone",
  "date",
  "updated",
  "board",
]);
/** Keys whose words count as a heading. */
const HEADING = new Set(["title", "eyebrow", "heading", "label", "question", "name", "tagline"]);
/** Characters of words kept per document (a long legal text is still found by its first part). */
const PER_DOC = 40_000;
/** Nesting the walk follows. */
const DEPTH = 8;

const skippedKey = (k: string) => SKIP.has(k) || /(?:Href|Url|Id|Key|Ref)$/.test(k);
/** A string that is an address, a token or has no letter: not words. */
const notWords = (s: string) =>
  /^(?:https?:|mailto:|tel:|sms:|\/|#)/.test(s) || !/\p{L}/u.test(s) || /^\{\{[^}]+\}\}$/.test(s);

/** The section words, headings and bodies, in reading order. */
function collect(
  value: unknown,
  key: string,
  depth: number,
  out: { headings: string[]; bodies: string[]; size: number },
): void {
  if (depth > DEPTH || out.size > PER_DOC) return;
  if (typeof value === "string") {
    const text = value.replace(/\s+/g, " ").trim();
    if (!text || notWords(text)) return;
    (HEADING.has(key) ? out.headings : out.bodies).push(text);
    out.size += text.length;
    return;
  }
  if (Array.isArray(value)) {
    for (const v of value) collect(v, key, depth + 1, out);
    return;
  }
  if (value && typeof value === "object")
    for (const [k, v] of Object.entries(value)) if (!skippedKey(k)) collect(v, k, depth + 1, out);
}

/** The index over `sources`: one entry per path (the first wins), closed documents left out. */
export function buildSearchIndex(sources: readonly SearchSource[]): SearchEntry[] {
  const seen = new Set<string>();
  const entries: SearchEntry[] = [];
  for (const s of sources) {
    if (s.noIndex || seen.has(s.path)) continue;
    seen.add(s.path);
    const out: { headings: string[]; bodies: string[]; size: number } = {
      headings: [],
      bodies: [],
      size: 0,
    };
    collect(s.sections, "sections", 0, out);
    const title = s.title.trim();
    const description = s.description.trim();
    entries.push({
      path: s.path,
      title,
      description,
      headings: out.headings,
      bodies: out.bodies,
      folded: [
        { text: foldSearchText(title), weight: 8 },
        ...out.headings.map((h) => ({ text: foldSearchText(h), weight: 4 })),
        { text: foldSearchText(description), weight: 3 },
        ...out.bodies.map((b) => ({ text: foldSearchText(b), weight: 1 })),
      ],
    });
  }
  return entries;
}

/**
 * The pages holding every word of the query, best first (a word in the title counts most, then a
 * heading, the description, the body; the words side by side add a little). Ties keep the index's
 * order. Fewer than two letters answers nothing.
 */
export function searchWebsite(
  index: readonly SearchEntry[],
  rawQuery: string | null | undefined,
): WebSearchResult {
  const query = cleanSearchQuery(rawQuery);
  const terms = searchTerms(query);
  if (!terms.length) return { query, hits: [], total: 0 };
  const phrase = terms.join(" ");
  const scored: { hit: WebSearchHit; score: number; order: number }[] = [];
  index.forEach((e, order) => {
    let score = 0;
    for (const term of terms) {
      const found = e.folded.filter((p) => p.text.includes(term));
      if (!found.length) return;
      score += Math.max(...found.map((p) => p.weight)) + found.length * 0.01;
    }
    if (terms.length > 1 && e.folded.some((p) => p.text.includes(phrase))) score += 2;
    const source =
      [e.description, ...e.bodies, ...e.headings].find((t) => {
        const f = foldSearchText(t);
        return terms.some((term) => f.includes(term));
      }) ?? e.description;
    scored.push({
      hit: { path: e.path, title: e.title || e.path, snippet: searchSnippet(source, terms) },
      score,
      order,
    });
  });
  scored.sort((a, b) => b.score - a.score || a.order - b.order);
  return {
    query,
    hits: scored.slice(0, SITE_SEARCH_LIMITS.results).map((s) => s.hit),
    total: scored.length,
  };
}
