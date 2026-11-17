// Academorix file contract:
// Purpose: Lists the fifteen site languages with their Beta flags and the URL language-prefix pattern, mirrored from the api package.
// Boundary: what locales.function declares and nothing the rest of the site_control module owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md
/**
 * The site languages (fifteen), as `packages/academorix/api/src/website.ts` `WEBSITE_LOCALES` lists them,
 * mirrored here because Encore's parser reads wire types from this service and the service keeps no
 * runtime import of the api package for the website contract. `locales.test.ts` reads both files (and the
 * landing's `apps/web/lib/i18n/locale.ts`) and fails on any difference in ids, order or Beta flags.
 *
 * The id of a language equals its URL prefix and the content engine's `language` value (English is the
 * unprefixed default; its documents may carry no `language` and count as `en`).
 *
 * Two different questions use two different lists:
 *   - PAGE-LEVEL status (Pages, page detail, structure paths, activity, publish / schedule, fallbacks):
 *     all fifteen (`LOCALES` in `content-rule.ts`).
 *   - WORDING an editor writes in Ops (promotion copy, status notes, provider wording, header button
 *     labels): English, Arabic and Russian only (`LOCALES` in `promotion-rule.ts`). Every other language
 *     reads the English words (`asLocale`); no endpoint throws on any of the fifteen ids.
 */
export interface SiteLocale {
  id: string;
  /** A native reader has not read this language yet (the site shows a "Beta" chip). */
  beta: boolean;
}

export const SITE_LOCALES: readonly SiteLocale[] = [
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

export const SITE_LOCALE_IDS: readonly string[] = SITE_LOCALES.map((l) => l.id);

/** Every language prefix a site path may start with (`/hi/pricing`; English has none). */
export const LOCALE_PREFIX = new RegExp(`^/(${SITE_LOCALE_IDS.join("|")})(?=/|$)`);
