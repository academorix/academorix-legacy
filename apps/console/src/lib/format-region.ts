/*
 * The region the console writes dates and times for (ACA-2646). The console's languages carry no
 * region ("en", "ar"), and English is written two ways: "Nov 14, 2026" in the United States and
 * "14 Nov 2026" in the United Kingdom and most of the world. For English the browser's own
 * language list says which ("en-GB" in the person's browser settings), so an en-GB session reads
 * British dates and the 24-hour clock everywhere the shared formatters write one. Other languages
 * keep their tag: a region never changes their calendar (Arabic in Saudi Arabia is Umm al-Qura) or
 * their digits. Pure, so `format-region.test.ts` runs it under node:test.
 */

const REGION = /^(?:[A-Za-z]{2}|\d{3})$/;

/** The languages whose region the browser's list may set (date order and clock only). */
const REGIONAL = new Set(["en"]);

/** "en-GB" -> { lang: "en", region: "GB" }; "en" -> { lang: "en", region: null }. */
function split(tag: string): { lang: string; region: string | null } {
  const [lang = "", ...rest] = tag.split(/[-_]/);
  let region: string | null = null;
  for (const part of rest) {
    if (part.length === 1) break; // an extension singleton ("u", "x") ends the search
    if (REGION.test(part)) {
      region = part.toUpperCase();
      break;
    }
  }
  return { lang: lang.toLowerCase(), region };
}

/**
 * The region to format the UI language in: the first entry of the browser's language list in the
 * same language that names a region, for English only; null otherwise (the language's own default).
 */
export function formatRegion(locale: string, device: readonly string[]): string | null {
  const { lang, region } = split(locale);
  if (!REGIONAL.has(lang) || region) return null;
  for (const tag of device) {
    const d = split(tag);
    if (d.lang === lang && d.region) return d.region;
  }
  return null;
}

/** The browser's language list (empty where there is no browser). */
export function deviceLanguages(): readonly string[] {
  if (typeof navigator === "undefined") return [];
  if (navigator.languages?.length) return navigator.languages;
  return navigator.language ? [navigator.language] : [];
}
