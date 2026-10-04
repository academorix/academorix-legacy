# Brief: landing-ru

|             |                                         |
| ----------- | --------------------------------------- |
| Agent       | `build`                                 |
| Spec / task | Russian locale for the landing (`/ru`)  |
| Date        | 2026-10-04                              |

## Goal

The landing (`apps/web`) serves a complete Russian site under `/ru/...`, mirroring the Arabic one under `/ar/...`,
left-to-right, with a Russian translation dictionary for every document the Arabic dictionaries cover.

## Read first (absolute paths, in this order)

- {{WT}}/AGENTS.md
- {{WT}}/apps/web/lib/i18n/locale.ts
- {{WT}}/apps/web/lib/marketing/content/index.ts
- {{WT}}/apps/web/lib/marketing/content/ar/index.ts
- {{WT}}/apps/web/lib/marketing/content/ar/translate.ts
- {{WT}}/apps/web/lib/marketing/content/ar/pricing.ts
- {{WT}}/apps/web/app/ar/layout.tsx
- {{WT}}/apps/web/app/ar/page.tsx
- {{WT}}/apps/web/app/ar/pricing/page.tsx
- {{WT}}/apps/web/app/sitemap.ts

## Files you may touch

- {{WT}}/apps/web/lib/i18n/locale.ts
- {{WT}}/apps/web/lib/marketing/content/index.ts
- NEW folder {{WT}}/apps/web/lib/marketing/content/ru/ (one file per file in `content/ar/`, same names)
- NEW folder {{WT}}/apps/web/app/ru/ (one file per file in `app/ar/`, same relative paths)
- {{WT}}/apps/web/app/sitemap.ts
- {{WT}}/apps/web/lib/marketing/og/card.tsx
- {{WT}}/apps/web/lib/marketing/og/assets.ts
- {{WT}}/apps/web/components/site/fonts.ts
- {{WT}}/apps/web/components/marketing/library/format.ts
- any existing `*.test.ts` under apps/web/lib that enumerates locales (add `ru` cases only)

## Files you must not touch

- `package.json` dependencies, `pnpm-workspace.yaml`, `pnpm-lock.yaml`, `docs/**`, `tools/**`, `.agents/**`
  (except reading this brief), `.mcp.json`, `apps/studio/**`, `apps/web/app/(en)/**`, `apps/web/app/ar/**`,
  `apps/web/lib/marketing/content/ar/**`, `apps/web/next-env.d.ts`, every other app or package, every file not listed above.

## Steps

1. `locale.ts`: `LOCALES = ["en", "ar", "ru"]`; `LOCALE_META.ru = { dir: "ltr", label: "Русский", htmlLang: "ru", ogLocale: "ru_RU" }`.
   Keep every function generic (they already use `DEFAULT_LOCALE` and `LOCALES`). Update the doc comment (Russian under `/ru`).
2. For each file in `apps/web/lib/marketing/content/ar/` create the same file in `content/ru/` with the same
   exports and the same keys/structure, but Russian text: natural, grammatical Russian for owners of sports academies
   (concise, confident; not word-for-word). Keep product names (Academorix, Footbar), numbers, prices, currency codes,
   URLs and slugs unchanged. Rename exported identifiers from `arabic*` to `russian*` (e.g. `arabicDoc` → `russianDoc`)
   inside `content/ru/index.ts`. Legal documents keep the "Pending legal review — English prevails" notice, in Russian.
   Work file by file; after each file run the typecheck in Verify.
3. `content/index.ts`: wherever it branches on `locale === "ar"` to apply the Arabic dictionaries or Arabic
   navigation/site settings, add the equivalent branch for `"ru"` using the `content/ru` exports. The path-stripping
   regex `^\/ar(?=\/|$)` must also strip `/ru`. Sanity documents for `ru` don't exist yet: `ru` always uses the local
   Russian dictionaries (same fallback the Arabic path uses when the dataset has no Arabic document).
4. `app/ru/`: copy every file of `app/ar/` to the same relative path under `app/ru/`, then in the copies replace the
   locale constant/argument `"ar"` with `"ru"` and any `dir="rtl"`/RTL-only code with the LTR equivalent. Arabic-only
   components (`rtl-demo.tsx`, the Arabic wordmark geometry) must not be used on `/ru`: use what `app/(en)` uses there.
5. `sitemap.ts`: include `/ru` pages and `ru` alternates (hreflang) next to `ar`.
6. `og/card.tsx`, `og/assets.ts`, `components/site/fonts.ts`, `library/format.ts`: wherever they special-case `ar`,
   make `ru` behave like `en` (LTR, Latin layout) but with Russian text from the dictionaries; the brand font has no
   Cyrillic glyphs, so for `ru` fall back to a system sans-serif stack (no new font files, no new dependencies).

## Standards (copy; do not shorten)

Follow `AGENTS.md` rules: screens use hooks from `@academorix/api/react` only; wording from
`sport(key)` / `terminology()`; money in integer minor units; writes through `use*` mutation hooks; Uniwind
classes and theme tokens; no secrets in any file, test, log or comment; sentinel values
`sentinel-<topic>-<hex>-never-printed`. Never run any git command that writes. Never read `.env*` or
`.secrets*`. One pnpm command at a time.

## Verify (one at a time, all must exit 0)

pnpm --filter @academorix/web typecheck
pnpm --filter @academorix/web lint
pnpm --filter @academorix/web test
pnpm exec oxfmt --check apps/web/lib apps/web/app/ru apps/web/components

## Report

List every file created/changed, any English left in `content/ru` (should be none except names/URLs), and anything you could not mirror.
