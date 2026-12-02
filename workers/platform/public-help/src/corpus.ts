/**
 * The public corpus, the pure part (ADR 0083 section 6 "The data boundary", A1): the pages the
 * help-corpus generator reads (scripts/build-corpus.ts) become one Markdown object each, keyed for
 * the R2 bucket that AI Search indexes.
 *
 *   - English and Arabic only (`CORPUS_LOCALES`, ADR 0083 A2 corpus rule): a page in any other
 *     locale is refused as `locale_not_in_corpus`;
 *   - public pages only: a page outside the allow-list (sources.ts) is refused;
 *   - the legal and privacy pages enter as a title and a link only, never their text;
 *   - a page carrying an email address, a phone number or a prefixed id is refused (scrub.ts);
 *   - an empty page and a second page with the same key are refused.
 * The refused list names the page and the reason, never the matched value.
 */

import { CORPUS_LOCALES, isCorpusLocale, type PublicLocale } from "./locales.ts";
import { findPersonalData, type PersonalDataKind } from "./scrub.ts";
import { allowedUrl, corpusKey, isLinkOnly } from "./sources.ts";

/** The corpus locales (en, ar), re-exported here beside the rules that use them. */
export { CORPUS_LOCALES };

/** Where a page comes from. */
export type CorpusSource = "landing" | "help";

/** One public page as the generator reads it. */
export interface CorpusPage {
  source: CorpusSource;
  locale: PublicLocale;
  url: string;
  title: string;
  /** The page's plain-text lines (ignored for a link-only page). */
  lines: readonly string[];
}

/** One object for the corpus bucket. */
export interface CorpusObject {
  key: string;
  body: string;
  url: string;
  title: string;
  locale: PublicLocale;
  source: CorpusSource;
  linkOnly: boolean;
}

/** Why a page stayed out. */
export type RefusalReason =
  | "locale_not_in_corpus"
  | "outside_allow_list"
  | "personal_data"
  | "empty"
  | "duplicate_key";

/** A page that stayed out. */
export interface CorpusRefusal {
  url: string;
  locale: PublicLocale;
  reason: RefusalReason;
  kinds?: PersonalDataKind[];
}

/** The built corpus. */
export interface Corpus {
  objects: CorpusObject[];
  refused: CorpusRefusal[];
}

const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();

/** One page's Markdown: its title, where it lives, then its text (or the link-only line). */
export function pageBody(title: string, url: string, lines: readonly string[] | null): string {
  const head = [`# ${oneLine(title)}`, "", `Source: ${url}`, ""];
  const text = lines
    ? lines.map(oneLine).filter(Boolean)
    : [`This page is linked only. Read it at ${url}`];
  return [...head, ...text, ""].join("\n");
}

/** Build the corpus objects from the generator's pages. */
export function buildCorpus(pages: readonly CorpusPage[]): Corpus {
  const objects: CorpusObject[] = [];
  const refused: CorpusRefusal[] = [];
  const keys = new Set<string>();
  for (const page of pages) {
    const refuse = (reason: RefusalReason, kinds?: PersonalDataKind[]) =>
      refused.push({ url: page.url, locale: page.locale, reason, ...(kinds ? { kinds } : {}) });
    if (!isCorpusLocale(page.locale)) {
      refuse("locale_not_in_corpus");
      continue;
    }
    const url = allowedUrl(page.url);
    const key = url ? corpusKey(page.locale, url.href) : null;
    if (!url || !key) {
      refuse("outside_allow_list");
      continue;
    }
    const title = oneLine(page.title);
    const linkOnly = isLinkOnly(url.href);
    const lines = linkOnly ? null : page.lines.map(oneLine).filter(Boolean);
    if (!title || (lines !== null && !lines.length)) {
      refuse("empty");
      continue;
    }
    const body = pageBody(title, url.href, lines);
    const kinds = findPersonalData(body);
    if (kinds.length) {
      refuse("personal_data", kinds);
      continue;
    }
    if (keys.has(key)) {
      refuse("duplicate_key");
      continue;
    }
    keys.add(key);
    objects.push({
      key,
      body,
      url: url.href,
      title,
      locale: page.locale,
      source: page.source,
      linkOnly,
    });
  }
  return { objects, refused };
}
