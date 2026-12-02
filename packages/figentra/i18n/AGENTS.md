# @academorix/i18n — agent rules

- No hard-coded user-facing string in an app. Add the key to the catalogs and run
  `pnpm --filter @academorix/i18n check`.
- The core names no locale. The locale list and catalogs live in `src/core/definitions/` and `assets/lang/`.
- Tenant wording (level names, the academy's labels) goes through `tenantLabelOverrides`. Do not
  hard-code a level word such as "Branch" anywhere.
- Money, dates and numbers use the formatters here, not `Intl` directly in a screen.
- Keep RTL support in the logical-side helpers (`logicalSide`, `isolate`). Do not hard-code left or right.
- Never import from `services/` or `apps/`.
- Per-module catalogs (backlog 11.10, in progress): `defineMessages(ns, …)` + `createMessageRegistry()` lazy-load `assets/lang/<lang>/<namespace>.json`; `scripts/split-catalogs.mjs --write` does the split. Until consumers move, the flat `assets/lang/<lang>.json` stays the source of truth.

## Edge page keys (`edge.page.*`, ACA-3025)

The Cloudflare edge Worker's own pages (unknown-host 404, outage) read the `edge.page.*` keys, in all fifteen languages. They
are not looked up at runtime: `workers/platform/edge/scripts/gen-edge-pages.mjs` bundles ONLY those keys into the Worker at
build time (a drift check runs in the edge's `lint` and tests), and `apps/sites/sites/scripts/gen-outage-words.mjs` generates the
sites Worker's cold-cache outage words from `edge.page.outage.*`. Change one of these texts here, then run `gen:pages` in the edge
and `node scripts/gen-outage-words.mjs` in the sites app. A new `edge.page.*` key needs all fifteen catalogues.

## Hosting texts in the newer languages (ACA-2125, ACA-2624)

A text whose English says where academy data is hosted or processed (it names Doha, or it is one of
the `HOSTING_KEYS` in `src/check/data-hosting-claims.test.ts`) is translated only in the catalogues
with a native review mark: `en` and `ar` today. Every machine-translated catalogue (`ru` since the
CTO ruling of 29 Nov 2026, and the twelve newer ones, `NEWER_LOCALES`) leaves it out and shows the
English, except the two family consent keys ruled into every language (ACA-2523), which only a
natively reviewed catalogue translates. Never machine-translate one of these texts: reviewed wording
first, then the translation. `hostingFallbackLocales()` is the one list of the languages that fall
back; both rules feed it, and the stricter wins.

To lift the fallback for one newer language, once a native reader has reviewed its hosting wording:

1. Add the reviewed translation of every hosting text to `locales/<lang>.json`, with the English
   ICU arguments (`{region}` keeps the place).
2. Record the review in `HOSTING_WORDING_REVIEWED` (`definitions/locales.ts`): the reader's name
   and the day, `YYYY-MM-DD`. The language's review mark must also be `"native"` in
   `ACADEMORIX_LOCALE_DEFINITIONS`: a machine-translated catalogue always falls back.
3. Remove `locales/<lang>.json` from `fallbackToEnglish.targets` in `check.config.json`.
4. Add the language's place words to the region registry's hosting text
   (`dataRegionHosting` in `@academorix/domain`, which today reads `en`, `ar` and `ru`) if the
   reviewer supplied them; until then that language reads the English place name.
5. Run `pnpm --filter @academorix/i18n test` and the processed-in notice tests in the console and
   the phone: they read the same list (`hostingFallbackLocales()`), so a lifted language is held
   to the reviewed rule and a language still falling back must carry none of these texts.

## Catalogue parts (ACA-2653 R1)

A part is a slice of the catalogue stored per language in `assets/lang/<lang>/<part>.json`, so a product app loads it
without the rest. Keys keep their full dotted names; a part is where a key is stored. `assets/lang/parts.json` lists the
parts, the prefixes that belong to each and how many keys each language has in it. Today: `venue` (`console.venue.*`, `console.venueBench.*`, `console.venueEditor.*`, `console.venueWall.*`; the cameras keys `console.venueCameras.*` are the Vision view's and stay in the main file).

- Every tool that needs all the keys of a language reads it with `scripts/catalogue-parts.mjs` (`readCatalogue`: the
  main file and its parts): the check, the readiness and tracker scripts do. `AcademorixMessageKey` includes English's
  parts.
- `node scripts/move-part.mjs <part> [--write]` moves a part's keys out of every language's main file in one run and
  checks that the count before equals the count after (and the names) before and after writing.
- Apps load a part through `@academorix/web-ui/parts` (`createPartLoader`, `PartStrings`); the console's build serves each
  part as `virtual:catalog-part/<part>/<lang>` (`apps/academorix/console/src/build/catalog-parts.plugin.ts`).

## PII

none | — | —

## Strings split core / rest (ACA-3042, shared by the console and Oversight)

An app that ships all fifteen catalogues in its first load adds ~500 KiB gzip to every member's download. The split lives
here so each app reuses one mechanism:

- `@academorix/i18n/strings` (runtime, `src/core/strings/`): `createStringsStore` (per-language, per-namespace loads; `withStrings`
  for a lazy module; `ensureLanguage` = the language overlay, core first then the rest; `loadEverything`; `complete`) and
  `<StringsGate store namespaces>` (suspends a screen behind the route's skeleton until its part is in).
- `@academorix/i18n/strings/split` (build, pure): `namespaceIds`, `splitCatalog`, `loadersModule`, `rewriteImports`, `preloadFiles`.
- `@academorix/i18n/strings/scan` (build, Node: reads the files): the key scan an app's split is decided from (`keyLiterals`,
  `scanGraph` over the static import graph and the workspace packages' sources, `resolveImport`, `referencedKeys`). The app keeps
  only its own part: its shell's entry files and its `@/` folder (moved from the console's build folder, ACA-3049).
- `@academorix/i18n/strings/trie` and `@academorix/i18n/strings/indexed` (build, pure): English shipped as a trie of its keys
  (`trieModule`, `trieOrder`) and a translation as values in English's key order (`indexCatalog`, `indexedModule`).
  Build-time only: their `node` export condition is the TypeScript source (Node strips the types), so a Vite config
  imports them by the package's name before any workspace package has a `dist/`. They import nothing but Node's own
  modules and must stay erasable TypeScript (no enum, no namespace, no parameter property).
- The app decides what is core (`shell`) and which route namespace a key belongs to by scanning its own sources, serves
  `virtual:<app>-ns/<ns>-<lang>` modules and wires the plugin (the console: `apps/academorix/console/src/build/catalog-namespaces.plugin.ts`).
- Rules (ui.md 5g.13): a lazy screen suspends with the standard skeleton until its part loads; no raw key, no shift. The app passes
  `missingText` to `I18nProvider`: a key no loaded namespace holds shows nothing and asks for every namespace; once all are in a
  missing key shows as before. The union of an app's namespaces is its catalogue, key for key, in every language.
