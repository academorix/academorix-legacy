import { isSiteText } from "./site-assistant";
import { SITE_LOCALES, type SiteLocale, type SiteText } from "./site";

// ───────────────────────────── academy website search (ACA-2482) ─────────────────────────────
//
// The search of an academy's own website (`GET /sites/search`, marketing site-search.ts; the
// results page `/search` of apps/sites). Pure: the service hands it the published document it
// already serves (`publicSite`), so only what a visitor can read on the site's pages is searched,
// and nothing is stored or indexed anywhere else.
//
// What is read, per page: its title, its description and, per section, an allow-list of the
// academy's own words (headings, intros, bodies, notes, list items, questions and answers, event
// names). Never read: contact details (email, phone, street), quotes and their roles (a
// guardian's words), pictures and their descriptions, links, ids, prices and settings. So a hit
// carries no personal data: only a page's path, its title and a short extract of its own words.
// Generated pages (branches, programmes, news posts) are not pages of the document and are not
// searched; the published pages are.

/** Bounds of the search. */
export const SITE_SEARCH_LIMITS = {
  /**
   * Characters of the query that are read (the rest is dropped): the sites' page query keeps 64
   * characters of a value (apps/sites `siteQuery`), so the endpoint reads no more.
   */
  query: 64,
  /** A query shorter than this (after folding) is not searched. */
  minQuery: 2,
  /** Words of the query that are matched. */
  terms: 8,
  /** Pages answered at most. */
  results: 20,
  /** Characters of an extract. */
  snippet: 180,
} as const;

/** One page that matched, in the visited language. */
export interface SiteSearchHit {
  /** The page's path in the document (`/`, `/programmes`): the caller adds the language. */
  path: string;
  title: string;
  /** Up to `SITE_SEARCH_LIMITS.snippet` characters of the page's own words, around the match. */
  snippet: string;
}

/** What the search answers. */
export interface SiteSearchResult {
  /** The query as it was read (trimmed and cut to the limit). */
  query: string;
  /** The language the pages were read in (the visited one when the site publishes it). */
  locale: SiteLocale;
  hits: SiteSearchHit[];
  /** Pages that matched, before the `results` cut. */
  total: number;
}

/** True when `v` is the shape `GET /sites/search` answers (the sites app reads it with this). */
export function isSiteSearchResult(v: unknown): v is SiteSearchResult {
  if (!v || typeof v !== "object") return false;
  const query = field(v, "query");
  const locale = field(v, "locale");
  const total = field(v, "total");
  const hits = field(v, "hits");
  return (
    typeof query === "string" &&
    typeof locale === "string" &&
    SITE_LOCALES.some((l) => l === locale) &&
    typeof total === "number" &&
    Number.isInteger(total) &&
    total >= 0 &&
    Array.isArray(hits) &&
    hits.every(
      (h: unknown) =>
        !!h &&
        typeof h === "object" &&
        typeof field(h, "path") === "string" &&
        typeof field(h, "title") === "string" &&
        typeof field(h, "snippet") === "string",
    )
  );
}

/** A page of either document schema, as far as the search reads it. */
export interface SiteSearchPage {
  path: string;
  title: SiteText;
  /** A page the academy took off the site (a redesigned site's): never searched. */
  hidden?: boolean;
  seo?: { description?: SiteText } | null;
  sections: readonly object[];
}

/** A published document of either schema, as far as the search reads it. */
export interface SiteSearchDocument {
  defaultLocale: SiteLocale;
  /** A redesigned site's languages; a classic site has none (its three are all served). */
  locales?: readonly SiteLocale[];
  pages: readonly SiteSearchPage[];
}

/** Section kinds never read: contact details, guardians' quotes, pictures. */
const SKIPPED_KINDS = new Set(["contact", "quotes", "gallery"]);
/** A section's own fields that are the academy's words, in reading order. */
const HEADING_KEYS = ["eyebrow", "title", "subtitle", "caption"] as const;
const BODY_KEYS = ["intro", "body", "note", "offersNote", "doneText"] as const;
/** The words of a list item, per kind (anything else an item holds is never read). */
const ITEM_KEYS: Readonly<Record<string, readonly string[]>> = {
  features: ["title", "body"],
  faq: ["question", "answer"],
  numbers: ["label"],
  events: ["title", "description", "venue"],
};

/** Arabic letters with several written forms, folded to one. */
const ARABIC_FOLD: Readonly<Record<string, string>> = {
  أ: "ا",
  إ: "ا",
  آ: "ا",
  ٱ: "ا",
  ى: "ي",
  ة: "ه",
  ؤ: "و",
  ئ: "ي",
};
/** The Arabic tatweel (a stretch, not a letter). */
const TATWEEL = "ـ";
/** Russian й is a letter of its own, not и with a mark: kept. */
const KEPT = new Set(["й", "Й"]);

/** One character folded for matching: lower case, no accents or Arabic vowel marks. */
function foldChar(ch: string): string {
  if (ch === TATWEEL) return "";
  if (KEPT.has(ch)) return "й";
  const arabic = ARABIC_FOLD[ch];
  if (arabic) return arabic;
  return ch
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase();
}

interface Folded {
  text: string;
  /** For each character of `text`, the index in the original string it came from. */
  from: number[];
}

/** `s` folded for matching, with where each folded character came from. */
function foldWithMap(s: string): Folded {
  let text = "";
  const from: number[] = [];
  let i = 0;
  for (const ch of s) {
    const f = /\s/u.test(ch) ? " " : foldChar(ch);
    for (const c of f) {
      text += c;
      from.push(i);
    }
    i += ch.length;
  }
  return { text, from };
}

/**
 * Text folded for matching: case, accents and Arabic vowel marks ignored, Arabic letter forms
 * joined (أ إ آ → ا, ى → ي, ة → ه), the tatweel dropped, Russian ё read as е, spaces collapsed.
 */
export function foldSearchText(s: string): string {
  return foldWithMap(s).text.replace(/\s+/g, " ").trim();
}

/** The query as it is read: trimmed, cut to the limit, inner spaces collapsed. */
export function cleanSearchQuery(raw: string | null | undefined): string {
  return [...(raw ?? "").replace(/\s+/g, " ").trim()]
    .slice(0, SITE_SEARCH_LIMITS.query)
    .join("")
    .trim();
}

/**
 * The query's words, folded: letters and digits only, each once, at most `terms` of them. Empty
 * when the folded query is shorter than `minQuery` (a one-letter search answers nothing).
 */
export function searchTerms(query: string): string[] {
  const folded = foldSearchText(cleanSearchQuery(query));
  if ([...folded.replace(/[^\p{L}\p{N}]+/gu, "")].length < SITE_SEARCH_LIMITS.minQuery) return [];
  const words = folded.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  return [...new Set(words)].slice(0, SITE_SEARCH_LIMITS.terms);
}

const isObject = (v: unknown): v is object => !!v && typeof v === "object" && !Array.isArray(v);

/** The value of `key` on `o` when it is one of the object's own fields. */
function field(o: object, key: string): unknown {
  for (const [k, v] of Object.entries(o)) if (k === key) return v;
  return undefined;
}

/** Text in `locale`, else the default language (a page shows its default words when it lacks one). */
function wordsIn(v: unknown, locale: SiteLocale, fallback: SiteLocale): string {
  if (!isSiteText(v)) return "";
  return (v[locale] ?? "").trim() || (v[fallback] ?? "").trim();
}

/** The academy's words of one page, split by weight, in reading order. */
interface PageWords {
  title: string;
  description: string;
  headings: string[];
  bodies: string[];
}

function pageWords(page: SiteSearchPage, locale: SiteLocale, fallback: SiteLocale): PageWords {
  const headings: string[] = [];
  const bodies: string[] = [];
  const add = (into: string[], v: unknown) => {
    const t = wordsIn(v, locale, fallback);
    if (t) into.push(t);
  };
  for (const section of page.sections) {
    if (!isObject(section)) continue;
    const kind = field(section, "kind");
    if (typeof kind !== "string" || SKIPPED_KINDS.has(kind)) continue;
    if (field(section, "hidden") === true) continue;
    for (const k of HEADING_KEYS) add(headings, field(section, k));
    for (const k of BODY_KEYS) add(bodies, field(section, k));
    const keys = ITEM_KEYS[kind];
    const items = field(section, "items");
    if (!keys || !Array.isArray(items)) continue;
    for (const item of items) {
      if (!isObject(item)) continue;
      keys.forEach((k, i) => add(i === 0 ? headings : bodies, field(item, k)));
    }
  }
  return {
    title: wordsIn(page.title, locale, fallback),
    description: wordsIn(page.seo?.description, locale, fallback),
    headings,
    bodies,
  };
}

/** The language a search reads: the visited one when the site serves it, else the default. */
export function searchLocale(doc: SiteSearchDocument, asked: SiteLocale | null): SiteLocale {
  if (!asked) return doc.defaultLocale;
  if (doc.locales && !doc.locales.includes(asked)) return doc.defaultLocale;
  return asked;
}

const WEIGHT = { title: 8, heading: 4, description: 3, body: 1 } as const;

/** An extract of `text` around the first term it holds, cut at word edges. */
export function searchSnippet(text: string, terms: readonly string[]): string {
  const plain = text.replace(/\s+/g, " ").trim();
  const max = SITE_SEARCH_LIMITS.snippet;
  const chars = [...plain];
  if (chars.length <= max) return plain;
  const folded = foldWithMap(plain);
  const at = terms
    .map((t) => folded.text.indexOf(t))
    .filter((i) => i >= 0)
    .sort((a, b) => a - b)[0];
  // Where the match starts in the original text, in characters (not UTF-16 units).
  const unit = at === undefined ? 0 : (folded.from[at] ?? 0);
  const startChar = Array.from(plain.slice(0, unit)).length;
  let start = Math.max(0, startChar - Math.floor(max / 3));
  if (start > 0) {
    const space = chars.slice(start, startChar).indexOf(" ");
    if (space >= 0) start += space + 1;
  }
  let end = Math.min(chars.length, start + max - 2);
  if (end < chars.length) {
    const back = chars.slice(start, end).lastIndexOf(" ");
    if (back > max / 2) end = start + back;
  }
  const cut = chars
    .slice(start, end)
    .join("")
    .replace(/[\s,;:.\-–]+$/u, "");
  return `${start > 0 ? "…" : ""}${cut}${end < chars.length ? "…" : ""}`;
}

/**
 * The pages of a published document that hold every word of the query, best first: a word in the
 * title counts most, then in a heading, the description, the body. Ties keep the document's own
 * page order. Each hit carries the page's path, title and an extract around the match.
 */
export function searchSite(
  doc: SiteSearchDocument,
  rawQuery: string,
  asked: SiteLocale | null,
): SiteSearchResult {
  const query = cleanSearchQuery(rawQuery);
  const locale = searchLocale(doc, asked);
  const terms = searchTerms(query);
  if (!terms.length) return { query, locale, hits: [], total: 0 };
  const scored: { hit: SiteSearchHit; score: number; order: number }[] = [];
  const seen = new Set<string>();
  doc.pages.forEach((page, order) => {
    // The public view already leaves hidden pages out; a hidden one here is still never read.
    if (page.hidden === true || seen.has(page.path)) return;
    seen.add(page.path);
    const w = pageWords(page, locale, doc.defaultLocale);
    const parts: { text: string; weight: number }[] = [
      { text: foldSearchText(w.title), weight: WEIGHT.title },
      ...w.headings.map((h) => ({ text: foldSearchText(h), weight: WEIGHT.heading })),
      { text: foldSearchText(w.description), weight: WEIGHT.description },
      ...w.bodies.map((b) => ({ text: foldSearchText(b), weight: WEIGHT.body })),
    ];
    let score = 0;
    for (const term of terms) {
      const found = parts.filter((p) => p.text.includes(term));
      if (!found.length) return;
      score += Math.max(...found.map((p) => p.weight)) + found.length * 0.01;
    }
    const phrase = terms.join(" ");
    if (terms.length > 1 && parts.some((p) => p.text.includes(phrase))) score += 2;
    // The extract: the first body, heading or description that holds a word, else the description.
    const source =
      [...w.bodies, ...w.headings, w.description].find((t) => {
        const f = foldSearchText(t);
        return terms.some((term) => f.includes(term));
      }) ??
      (w.description || w.bodies[0] || "");
    scored.push({
      hit: {
        path: page.path,
        title: w.title || page.path,
        snippet: searchSnippet(source, terms),
      },
      score,
      order,
    });
  });
  scored.sort((a, b) => b.score - a.score || a.order - b.order);
  return {
    query,
    locale,
    hits: scored.slice(0, SITE_SEARCH_LIMITS.results).map((s) => s.hit),
    total: scored.length,
  };
}
