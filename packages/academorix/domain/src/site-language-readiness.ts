import type { SiteLocale, SiteText } from "./site";
import { isSiteText } from "./site-assistant";
import { SITE_LOCALE_INFO } from "./site-locales";
import type { SiteDocumentV2 } from "./site-v2";

/*
 * Publish readiness per language (owner, 16 Nov 2026, fifteen languages): the academy's own text
 * (its pages) is written by the academy for each language it turns on. A text with no words in the
 * visitor's language shows the default language's (the existing fallback), so a half-written
 * language is allowed and never breaks the site; the editor's publish check shows each language as
 * "ready" or "N texts to write". Pure: the marketing service sends it with the draft, the editor and
 * the tests read the same answer.
 *
 * What counts: every text of the document (a `SiteText`: titles, bodies, labels, picture
 * descriptions ...) that has words in the default language; the names of chosen records (a team, a
 * branch, a coach) are the records' own and not counted. A language is ready when it has words
 * for all of them. English, Arabic and Russian are not special here; the twelve other languages are
 * Beta and carry `beta` (the editor asks the academy to confirm once, `betaConfirmed`).
 */

export interface SiteLanguageReadiness {
  locale: SiteLocale;
  isDefault: boolean;
  /** Not yet read by a native reader (the academy confirms once before turning it on). */
  beta: boolean;
  /** The academy has confirmed the Beta wording (`SiteDocumentV2.betaConfirmed`); true for a non-Beta one. */
  betaConfirmed: boolean;
  /** Texts the default language has words for. */
  total: number;
  /** Of those, texts this language has words for. */
  present: number;
  /** 0 to 100, rounded down; 100 only when nothing is missing. */
  percent: number;
  ready: boolean;
  /** Where the first missing texts are (`pages.home.sections.hero.title`), at most `limit`. */
  missing: string[];
}

/** How many missing paths one language lists (the rest are counted). */
export const SITE_READINESS_PATHS = 20;

/** Every text of a document with its path (pure, deterministic order). */
export function siteDocumentTexts(doc: SiteDocumentV2): { path: string; text: SiteText }[] {
  const out: { path: string; text: SiteText }[] = [];
  const walk = (v: unknown, path: string, depth: number) => {
    if (depth > 12 || v === null || typeof v !== "object") return;
    if (Array.isArray(v)) {
      v.forEach((x, i) => walk(x, `${path}.${(x as { id?: unknown } | null)?.id ?? i}`, depth + 1));
      return;
    }
    if (isSiteText(v)) {
      out.push({ path, text: v });
      return;
    }
    // A chosen record (`ref`) carries the record's own public names, written where the record is kept
    // (a team's name per language), not a text of the page: it is not counted here.
    if (typeof (v as { ref?: unknown }).ref === "string") return;
    for (const [k, x] of Object.entries(v)) {
      // The fields that are not words: who recorded a permission, refs, ids, the app block.
      if (k === "betaConfirmed" || k === "permission" || k === "ref") continue;
      walk(x, path ? `${path}.${k}` : k, depth + 1);
    }
  };
  walk(
    {
      announcement: doc.announcement,
      header: doc.header,
      footer: doc.footer,
      pages: doc.pages,
      seo: doc.seo,
    },
    "",
    0,
  );
  return out;
}

/**
 * Readiness of each language the document is published in, default first (pure). `locales`
 * defaults to the document's own list. `read` is the languages a native reader has read (Ops'
 * record): such a language is no longer Beta.
 */
export function siteLanguageReadiness(
  doc: SiteDocumentV2,
  locales: readonly SiteLocale[] = doc.locales ?? [doc.defaultLocale],
  read: Iterable<SiteLocale> = [],
): SiteLanguageReadiness[] {
  const readSet = new Set<SiteLocale>(read);
  const d = doc.defaultLocale;
  const texts = siteDocumentTexts(doc).filter((t) => !!t.text[d]?.trim());
  const confirmed = new Set<SiteLocale>(doc.betaConfirmed ?? []);
  const list = [d, ...locales.filter((l) => l !== d)];
  return [...new Set(list)].map((locale): SiteLanguageReadiness => {
    const gaps = locale === d ? [] : texts.filter((t) => !t.text[locale]?.trim());
    const total = texts.length;
    const present = total - gaps.length;
    const info = SITE_LOCALE_INFO[locale];
    return {
      locale,
      isDefault: locale === d,
      beta: info.beta && !readSet.has(locale),
      betaConfirmed: !info.beta || readSet.has(locale) || confirmed.has(locale),
      total,
      present,
      percent: total === 0 ? 100 : Math.floor((present / total) * 100),
      ready: gaps.length === 0,
      missing: gaps.slice(0, SITE_READINESS_PATHS).map((g) => g.path),
    };
  });
}
