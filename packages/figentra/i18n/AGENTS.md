# @academorix/i18n — agent rules

- No hard-coded user-facing string in an app. Add the key to the catalogs and run
  `pnpm --filter @academorix/i18n check`.
- The core names no locale. The locale list and catalogs live in `definitions/` and `locales/`.
- Tenant wording (level names, the academy's labels) goes through `tenantLabelOverrides`. Do not
  hard-code a level word such as "Branch" anywhere.
- Money, dates and numbers use the formatters here, not `Intl` directly in a screen.
- Keep RTL support in the logical-side helpers (`logicalSide`, `isolate`). Do not hard-code left or right.
- Never import from `services/` or `apps/`.
- Per-module catalogs (backlog 11.10, in progress): `defineMessages(ns, …)` + `createMessageRegistry()` lazy-load `locales/<lang>/<namespace>.json`; `scripts/split-catalogs.mjs --write` does the split. Until consumers move, the flat `locales/<lang>.json` stays the source of truth.

## Hosting texts in the newer languages (ACA-2125, ACA-2624)

A text whose English says where academy data is hosted or processed (it names Doha, or it is one of
the `HOSTING_KEYS` in `src/check/data-hosting-claims.test.ts`) is translated only in `en`, `ar` and
`ru`. The twelve newer catalogues (`NEWER_LOCALES`) leave it out and show the English, except the
two family consent keys ruled into every language (ACA-2523). Never machine-translate one of these
texts: reviewed wording first, then the translation.

To lift the fallback for one language, once a native reader has reviewed its hosting wording:

1. Add the reviewed translation of every hosting text to `locales/<lang>.json`, with the English
   ICU arguments (`{region}` keeps the place).
2. Record the review in `HOSTING_WORDING_REVIEWED` (`definitions/locales.ts`): the reader's name
   and the day, `YYYY-MM-DD`.
3. Remove `locales/<lang>.json` from `fallbackToEnglish.targets` in `check.config.json`.
4. Add the language's place words to the region registry's hosting text
   (`dataRegionHosting` in `@academorix/domain`, which today reads `en`, `ar` and `ru`) if the
   reviewer supplied them; until then that language reads the English place name.
5. Run `pnpm --filter @academorix/i18n test` and the processed-in notice tests in the console and
   the phone: they read the same list (`hostingFallbackLocales()`), so a lifted language is held
   to the reviewed rule and a language still falling back must carry none of these texts.

## PII

none | — | —
