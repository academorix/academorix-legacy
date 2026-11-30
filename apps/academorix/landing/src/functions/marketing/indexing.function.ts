/**
 * Which pages search engines may list (SEO audit 2026-11-11, L2–L4). Dependency-free, so
 * scripts/__tests__/indexing.test.mjs loads this file directly.
 *
 *   L2  A page in another language that stands in English (the dataset has no document in that
 *       language) is a copy of the English page: `noindex`, no hreflang, not in the sitemap.
 *   L3  A translated legal document is a draft (English prevails): `noindex`, decided here and
 *       never by a field an editor can forget. The one exception is a translation the owner
 *       approved as final, listed in the document's `translationFinal` (ACA-2108: terms, privacy
 *       and DPA v1.0 in Arabic), which is indexed like any page.
 *   L4  A sitemap entry's `lastmod` is the document's own date, never "now".
 */

import type { Locale } from "../i18n/locale.function";

type LocaleKey = Locale;
const BASE: LocaleKey = "en";

/** The few fields the rules read (every content and library document has them). */
export interface IndexDoc {
  _type: string;
  seo: { noIndex?: boolean | null };
  /** Set by the loader when the English document stands in for a missing translation. */
  englishFallback?: boolean;
  /** A legal document's locales with an approved, final translation (`LegalDoc.translationFinal`). */
  translationFinal?: readonly string[] | null;
}

export interface DocIndexing {
  /** The page carries `noindex` (it still passes links: `follow`). */
  noIndex: boolean;
  /** The locale whose URL is this page's canonical. */
  canonicalLocale: LocaleKey;
}

/** How one document is indexed in one locale. */
export function docIndexing(doc: IndexDoc, locale: LocaleKey): DocIndexing {
  // One signal only: `noindex`, self-canonical. (A canonical to the English URL beside a
  // `noindex` reads as a contradiction to search engines.)
  if (locale !== BASE && doc.englishFallback) return { noIndex: true, canonicalLocale: locale };
  if (locale !== BASE && doc._type === "legal" && !(doc.translationFinal ?? []).includes(locale))
    return { noIndex: true, canonicalLocale: locale };
  return { noIndex: !!doc.seo.noIndex, canonicalLocale: locale };
}

/**
 * The locales a page is indexable in, from its document in each locale (absent = no page).
 * hreflang and the sitemap list exactly these. Empty when the English page itself is `noindex`.
 */
export function indexableLocales<L extends LocaleKey>(
  byLocale: Partial<Record<L, IndexDoc | null | undefined>>,
  locales: readonly L[],
): L[] {
  const en = (byLocale as Partial<Record<LocaleKey, IndexDoc | null>>)[BASE];
  if (!en || docIndexing(en, BASE).noIndex) return [];
  return locales.filter((l) => {
    const doc = byLocale[l];
    return !!doc && !docIndexing(doc, l).noIndex;
  });
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}(T[\d:.]+(Z|[+-]\d{2}:\d{2})?)?$/;

/**
 * A document's own last-changed date for the sitemap: Sanity's `_updatedAt`, else the content's
 * `updated`, `publishedAt` or `date`. Undefined when the document carries none (the entry then
 * has no `lastmod`, which search engines trust more than a date that is always today).
 */
export function lastModifiedOf(doc: object): string | undefined {
  const d = doc as Record<string, unknown>;
  for (const key of ["_updatedAt", "updated", "publishedAt", "date"]) {
    const v = d[key];
    if (typeof v === "string" && ISO_DATE.test(v) && !Number.isNaN(Date.parse(v))) return v;
  }
  return undefined;
}
