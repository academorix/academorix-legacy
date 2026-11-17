/*
 * The runtime half of the website contract part: the shared list of site languages and the two
 * helpers that read it. `website.ts` is generated (from tools/scripts/data/contract-parts/website.json)
 * and re-exports this file, so every name is still imported from "./website".
 */
import type { WebsiteContentLocale, WebsiteLocale, WebsiteLocaleInfo } from "./website";

/**
 * THE shared list of site languages. `services/platform/website/locales.ts` mirrors it (a test reads both
 * files and fails on any difference), `apps/web/lib/i18n/locale.ts` `LOCALE_META` carries the same `beta`
 * flags, and Ops reads it from here. Every language except English and Arabic is Beta.
 */
export const WEBSITE_LOCALES: readonly WebsiteLocaleInfo[] = [
  { id: "en", beta: false },
  { id: "ar", beta: false },
  { id: "hi", beta: true },
  { id: "ur", beta: true },
  { id: "bn", beta: true },
  { id: "ml", beta: true },
  { id: "fil", beta: true },
  { id: "fa", beta: true },
  { id: "ru", beta: true },
  { id: "zh-hans", beta: true },
  { id: "fr", beta: true },
  { id: "es", beta: true },
  { id: "pt-br", beta: true },
  { id: "de", beta: true },
  { id: "tr", beta: true },
];

/** The page-level language ids, in order. */
export const WEBSITE_LOCALE_IDS: readonly WebsiteContentLocale[] = WEBSITE_LOCALES.map((l) => l.id);

export const isWebsiteContentLocale = (v: unknown): v is WebsiteContentLocale =>
  typeof v === "string" && (WEBSITE_LOCALE_IDS as readonly string[]).includes(v);

/** Which words a language reads where editors write only en, ar and ru: its own, else English. */
export const wordingLocaleOf = (v: unknown): WebsiteLocale => (v === "ar" || v === "ru" ? v : "en");
