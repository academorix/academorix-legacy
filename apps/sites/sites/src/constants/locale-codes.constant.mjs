/*
 * The fifteen language codes of a revamped academy site, in the owner's order (16 Nov 2026), as plain
 * JavaScript so the files that cannot import TypeScript (next.config.mjs, security-headers.mjs, the
 * build gate) read the same list as src/functions/locales.function.ts. `@academorix/domain` holds the platform's table
 * (`SITE_LOCALES`); scripts/site-locales.test.mjs fails when this list and that one differ.
 */
export const LOCALE_CODES = [
  "en",
  "ar",
  "hi",
  "ur",
  "bn",
  "ml",
  "fil",
  "fa",
  "ru",
  "zh-Hans",
  "fr",
  "es",
  "pt-BR",
  "de",
  "tr",
];

/** `en|ar|hi|…|zh-Hans|pt-BR|…`: the codes as a regular-expression or route-pattern alternative. */
export const LOCALE_ALT = LOCALE_CODES.join("|");
