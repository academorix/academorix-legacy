/**
 * The Apps store search (ACA-2603, wave a3): finds an app by what a person calls it, in English or
 * Arabic: its name ("Own domain", "نطاق خاص"), the partner it works with ("Odoo", "Meta",
 * "Twilio", "Footbar", "Unifonic"), another way of writing that partner ("Facebook", "ميتا"), a
 * word for what it does ("sms", "رواتب"), or the outside service that processes its data.
 *
 * The index is built from the catalogue and nothing else (`buildStoreSearchIndex` over the
 * generated entries of `catalogue.generated.json`: names, taglines, partners with their other
 * spellings, each row's search words and its processors, all written once in `catalogue-source.ts`
 * and carried into the file by the generator), plus the name the page shows an app by. It holds no
 * tenant, no academy, no session: the same public data for everyone, so it is built on the server
 * (`search-data.ts`) and handed to the page as plain data, and the search itself (`searchStore`)
 * runs in the visitor's browser without a request. What is typed goes nowhere: never to a server,
 * never to analytics.
 *
 * Matching reads a word the way `search-normalise.ts` folds it (case, accents, Arabic hamza,
 * ta marbuta, ya, tashkeel and tatweel), then scores each app by the best of its words:
 *
 *   the whole query is the word          100      "odoo" and Odoo
 *   the same without spaces               95      "uaepass" and "UAE PASS", "whats app" and "whatsapp"
 *   the word begins with the query        85      "own dom" and "Own domain"
 *   the same without spaces               80
 *   every query word begins a word        70      "calendar google" and "Google Calendar"
 *   the same with one slip                45      "twillio" and Twilio (words of five letters or more)
 *   every query word begins a word,       55      "تقويم Google": two or more words, each beginning a word of the app's
 *   across the app's words                          name, partner, synonyms and services (the words may sit in different places)
 *   a word of the app's one line          30      only a whole-word beginning of three letters or more
 *
 * plus a small bonus by where the word came from (name 10, partner 6, what it does 4, service 2,
 * the line 0). Ties keep the order the apps were given in (the shelves' order). Nothing ranks by
 * popularity, installs, ratings or price: the model holds none of them, and the order of equal
 * answers is the order the store is written in.
 *
 * A result is an app id and why it was found; the status beside it is the page's (the one status
 * source, for the environment the page is served in), so a Coming app is found and shows as Coming,
 * with no price and no install action.
 *
 * An empty result is a result, not an absence: it carries what was typed (cleaned of control
 * characters and capped) so the request surface of ACA-2607 opens with the name already filled in
 * (`requestPrefill`), and the request band's address can carry it now (`requestWithName`).
 */
import type { StoreText, StoreWords } from "./catalogue-model";
import {
  MAX_QUERY_TOKENS,
  cleanQueryText,
  compactSearch,
  editDistance,
  normaliseSearch,
  searchTokens,
} from "./search-normalise";

/** Where in an entry a word came from. */
export type SearchField = "name" | "partner" | "service" | "alias" | "tagline" | "bag";

/** What the search reads of an app: a catalogue entry has all of it (so does the generated file). */
export interface SearchableApp {
  /** The store's address segment (`odoo`, `own-domain`). */
  id: string;
  name: StoreText;
  tagline: StoreText;
  /** What people call the thing it does. */
  searchWords: StoreWords;
  /** The partners it works with: key, product name and the other ways it is written. */
  worksWith: readonly { key: string; name: string; alsoCalled: StoreWords }[];
  /** The outside services that process its data: key and name. */
  processing: readonly { key: string; name: string }[];
  /** Other names the page shows the app by (its shelf name, when the page words differ). */
  alsoNamed?: readonly string[];
}

/**
 * What the search reads of one catalogue entry, and nothing more: the generator writes this
 * projection of every entry to `search.generated.json`, so the page carries the search's few
 * fields, not the whole catalogue.
 */
export function searchableOf(entry: SearchableApp): SearchableApp {
  return {
    id: entry.id,
    name: { en: entry.name.en, ar: entry.name.ar },
    tagline: { en: entry.tagline.en, ar: entry.tagline.ar },
    searchWords: { en: [...entry.searchWords.en], ar: [...entry.searchWords.ar] },
    worksWith: entry.worksWith.map((p) => ({
      key: p.key,
      name: p.name,
      alsoCalled: { en: [...p.alsoCalled.en], ar: [...p.alsoCalled.ar] },
    })),
    processing: entry.processing.map((p) => ({ key: p.key, name: p.name })),
  };
}

/** One word of an app, folded. `shown` is the product name a result names ("Works with Meta"). */
export interface IndexTerm {
  field: SearchField;
  norm: string;
  shown?: string;
}

export interface IndexDoc {
  id: string;
  terms: IndexTerm[];
}

/** Plain data: safe to hand from the server to the page. Documents are in the store's order. */
export interface StoreSearchIndex {
  docs: IndexDoc[];
}

/** Fewest letters a query needs before anything is searched. */
export const MIN_QUERY_LENGTH = 2;
/** The pause after the last keystroke before the search runs (docs/standards/ui.md: 250 ms). */
export const SEARCH_DEBOUNCE_MS = 250;

const FIELD_BONUS: Readonly<Record<SearchField, number>> = {
  name: 10,
  partner: 6,
  alias: 4,
  service: 2,
  tagline: 0,
  bag: 0,
};

/** The index of the store: one document per app, in the order given. */
export function buildStoreSearchIndex(apps: readonly SearchableApp[]): StoreSearchIndex {
  const docs = apps.map((app): IndexDoc => {
    const terms: IndexTerm[] = [];
    const seen = new Set<string>();
    /** A word joins once, under the first (strongest) place it came from. */
    const add = (field: SearchField, text: string, shown?: string) => {
      const norm = normaliseSearch(text);
      if (norm === "" || seen.has(norm)) return;
      seen.add(norm);
      terms.push(shown === undefined ? { field, norm } : { field, norm, shown });
    };

    add("name", app.name.en);
    add("name", app.name.ar);
    for (const shown of app.alsoNamed ?? []) add("name", shown);
    add("name", app.id.replaceAll("-", " "));

    for (const partner of app.worksWith) {
      // A provider's own entry is that provider: its name is the app's name, nothing "works with".
      const own = partner.key === app.id;
      const field: SearchField = own ? "name" : "partner";
      const shown = own ? undefined : partner.name;
      add(field, partner.name, shown);
      for (const word of [...partner.alsoCalled.en, ...partner.alsoCalled.ar])
        add(field, word, shown);
    }

    for (const word of [...app.searchWords.en, ...app.searchWords.ar]) add("alias", word);

    for (const service of app.processing) add("service", service.name, service.name);

    // All of the above as one bag of words, so a query that mixes them ("تقويم Google",
    // "odoo محاسبة") is found although no single word holds both.
    const bag = [...new Set(terms.flatMap((t) => t.norm.split(" ")))];
    if (bag.length > 1) add("bag", bag.join(" "));

    add("tagline", app.tagline.en);
    add("tagline", app.tagline.ar);
    return { id: app.id, terms };
  });
  return { docs };
}

/** What a result says about why an app was found, for a line under its name. */
export interface SearchVia {
  field: SearchField;
  /** The partner's or service's product name, for a `partner` or `service` match; else null. */
  shown: string | null;
}

export interface StoreSearchHit {
  id: string;
  score: number;
  via: SearchVia;
}

/**
 * The answer to one query.
 *   idle    nothing to search yet (shorter than `MIN_QUERY_LENGTH` letters once folded);
 *   found   one or more apps, best first;
 *   empty   nothing matched: `request.name` is what was typed, ready for the request dialog.
 */
export interface StoreSearchResult {
  state: "idle" | "found" | "empty";
  /** What was typed, cleaned (control characters out, spaces collapsed, at most 80 characters). */
  query: string;
  hits: StoreSearchHit[];
  /** Set only when `state` is `empty`. */
  request: { name: string } | null;
}

interface Query {
  norm: string;
  compact: string;
  tokens: string[];
}

/** A query word that is one slip away from a word of the term (its first letter must match). */
function nearWord(word: string, words: readonly string[]): boolean {
  if (word.length < 5) return false;
  const max = word.length >= 9 ? 2 : 1;
  return words.some(
    (w) => w[0] === word[0] && w.length >= word.length - max && editDistance(word, w, max) <= max,
  );
}

function termScore(q: Query, term: IndexTerm): number {
  if (term.field === "bag") {
    const bag = term.norm.split(" ");
    const every = q.tokens.every((w) => bag.some((x) => x.startsWith(w)) || nearWord(w, bag));
    return q.tokens.length >= 2 && every ? 55 : 0;
  }
  if (term.norm === q.norm) return 100;
  const compact = compactSearch(term.norm);
  if (compact === q.compact) return 95;
  const words = term.norm.split(" ");
  if (term.field === "tagline") {
    return q.tokens.every((w) => w.length >= 3 && words.some((x) => x.startsWith(w))) ? 30 : 0;
  }
  if (term.norm.startsWith(q.norm)) return 85;
  if (compact.startsWith(q.compact)) return 80;
  let slip = false;
  for (const w of q.tokens) {
    if (words.some((x) => x.startsWith(w))) continue;
    if (!nearWord(w, words)) return 0;
    slip = true;
  }
  return slip ? 45 : 70;
}

/** The best score of a document and the word that gave it. */
function bestOf(q: Query, doc: IndexDoc): { score: number; via: SearchVia } | null {
  let best: { score: number; via: SearchVia } | null = null;
  for (const term of doc.terms) {
    const base = termScore(q, term);
    if (base === 0) continue;
    const score = base + FIELD_BONUS[term.field];
    if (best === null || score > best.score)
      best = { score, via: { field: term.field, shown: term.shown ?? null } };
  }
  return best;
}

/**
 * Searches the index. Pure and deterministic: the same index and text always give the same
 * answer, in the same order.
 */
export function searchStore(index: StoreSearchIndex, text: string): StoreSearchResult {
  const query = cleanQueryText(text);
  const tokens = searchTokens(text).slice(0, MAX_QUERY_TOKENS);
  const q: Query = { norm: tokens.join(" "), compact: tokens.join(""), tokens };
  if (q.compact.length < MIN_QUERY_LENGTH) return { state: "idle", query, hits: [], request: null };

  const found: { hit: StoreSearchHit; order: number }[] = [];
  index.docs.forEach((doc, order) => {
    const best = bestOf(q, doc);
    if (best) found.push({ hit: { id: doc.id, score: best.score, via: best.via }, order });
  });
  found.sort((a, b) => b.hit.score - a.hit.score || a.order - b.order);

  const hits = found.map((f) => f.hit);
  if (hits.length === 0) return { state: "empty", query, hits: [], request: { name: query } };
  return { state: "found", query, hits, request: null };
}

/** What the request dialog opens with: the typed name of an empty search, else null. */
export const requestPrefill = (result: StoreSearchResult): string | null =>
  result.state === "empty" ? (result.request?.name ?? null) : null;

/** A search line with its `{query}` and `{count}` filled in; any other brace is left as written. */
export function fillSearchLine(
  pattern: string,
  values: Readonly<Record<"query" | "count", string>>,
): string {
  return pattern.replace(/\{(query|count)\}/g, (_m, k: "query" | "count") => values[k]);
}

/**
 * The request band's address with the typed name in it, so an empty search asks for what was
 * looked for: an email address gets the name after its subject ("App request: Zoom"), encoded;
 * any other address (the request surface of ACA-2607, which takes the name through
 * `requestPrefill`), or an empty name, is left as it is.
 */
export function requestWithName(href: string, name: string): string {
  const typed = name.trim();
  if (!href.startsWith("mailto:") || typed === "") return href;
  const [base, query = ""] = href.split("?", 2);
  const params = query === "" ? [] : query.split("&");
  const at = params.findIndex((p) => p.toLowerCase().startsWith("subject="));
  if (at < 0) return `${base}?${[...params, `subject=${encodeURIComponent(typed)}`].join("&")}`;
  const next = params.map((p, i) => (i === at ? `${p}${encodeURIComponent(`: ${typed}`)}` : p));
  return `${base}?${next.join("&")}`;
}
