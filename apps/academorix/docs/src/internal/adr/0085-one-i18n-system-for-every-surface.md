# 0085 — One i18n system for every surface: one package with an edge entry, one locale list, one `negotiate()`, module namespaces, every surface in fifteen languages

- Status: Approved (r2), CTO 1 Dec 2026 (ACA-2963). The CTO approved r1 with twelve changes on 1 Dec ~07:05Z after
  an independent review; r2 applies all twelve, and the CTO confirmed r2 on 1 Dec 2026. The Cyrillic face (Roboto +
  Roboto Condensed 800 upright, IBM Plex Sans as the fallback) is OK, pending the owner's look (section 8). Nothing
  is built, moved or translated by this ADR. The build starts after the Window B merge (section 12); the translation
  track (section 13) starts once that merge has landed. All four of the lane's own choices are confirmed:
  - 24 KiB per Worker for the data budget, recorded per Worker in `packages/figentra/i18n/edge-budget.json`
    (section 1);
  - `q=0` also strikes the academy step (section 3);
  - a signed-out public academy site takes the academy from its verified host (section 3);
  - the `readiness.config.json` shape (section 9.1).
- Date: 2026-12-01 (r1); r2 the same day; r2 confirmed by the CTO the same day (r3 records it)
- Deciders: the owner (1 Dec 2026: "We are serving 15 languages. We need a full-fledged system, with the i18n package
  and everything, on day 1."; 19 Nov: languages carry no "Beta" label); the CTO (brief, 1 Dec ~08:45Z: the edge
  entry, `negotiate()`, module namespaces, every surface, the boundary guard, fonts per script, the translation flow,
  the ratchet, migration after Window B; r2 review, 1 Dec ~07:05Z: the done-when, the translation track as section 13,
  one readiness rule, the `negotiate()` fixes and test vectors, agent rules 10, 2, 4 and 3, the privacy input rule,
  the edge budget, the guards on edge pages, emails and PDFs, a Cyrillic face, the Arabic product-name check;
  r2 confirmation, 1 Dec: the four lane choices, the Cyrillic face pending the owner's look, the Beta removal and the
  `formatMoney()` collapse named in M1, the Arabic name counts in MA); drafted by Claude
- Builds on: ADR 0084 ("Module contribution points", section 10 "Locale namespaces"; on
  `docs/adr-ai-per-module-2026-12-01`, not yet on development), ADR 0068 (landing languages, amended here),
  ADR 0014 (academy hosts), ADR 0050 (the action catalogue and its error codes), ADR 0054 (assistant approval cards),
  ACA-2125 and ACA-2837 (legal and consent text stays in its approved language until a native reader signs it off),
  ACA-2947 (Arabic writes أكاديموريكس), ACA-2928 (maintenance page), ACA-2938 (status banner), ACA-2354 / ACA-2331
  (the translation tracker and language readiness), the locale-coverage ratchet (train 22d,
  `packages/academorix/cli/src/core/scripts/deploy/locale-coverage-baseline.mjs`), `apps/academorix/docs/src/internal/standards/ui.md` (type, RTL), `apps/academorix/docs/src/internal/standards/repo-layout.md`
  section 3 (`assets/lang/<locale>/<namespace>.json`)
- Follows Stackra: ADR 0080 with `@stackra/i18n` (`assets/lang/<locale>/<namespace>.json`, `<namespace>::<path>`
  keys, gen's loaders in `#stackra/i18n`); Window C converts the declarations to Stackra's form (the Window C ADR,
  0087, on `docs/adr-window-c-2026-12-01`)
- Amends: ADR 0068 decision "all Beta except English and Arabic" (no language carries a Beta label)
- Refs: ACA-2963

## Context

Academorix serves fifteen languages: English (the source), Arabic, Russian, French, Spanish, Portuguese (Brazil),
Hindi, Urdu, German, Turkish, Persian, Filipino, Bengali, Malayalam and Chinese (Simplified). The package
`@academorix/i18n` (`packages/figentra/i18n`) already holds the locale list (`definitions/locales.ts`, with a review
mark per catalogue), ICU messages with typed keys, region-aware formats, right-to-left helpers (`core/rtl.ts`,
including bidi isolation of an English fallback inside a right-to-left page), two QA pseudo-locales (`en-XA`,
`ar-XB`), React bindings for web and native, a hard-coded-string check (`scripts/check.mjs`), the legal-text guards
(`src/check/`), the translation tracker (`scripts/tracker.mjs`) and the readiness report (`scripts/readiness.mjs`).
What it does not have is reach: much of the product handles language on its own.

### The catalogue, measured (read-only, 1 Dec)

Leaf entries per catalogue, read with `git show` from the hub, compared key by key with English. "Missing" is the
English keys a language lacks. The locale-coverage ratchet (`node packages/academorix/cli/src/core/scripts/deploy/locale-coverage-baseline.mjs`, run
read-only in this lane's worktree) passes with a baseline of 0 errors: it is green because `check.config.json` lists
Bengali, Malayalam and Chinese as `partialTargets` (their gaps never fail) and allows the legal and data-hosting keys
of ACA-2125 / ACA-2837 to be absent from the full targets.

| Language | development `4e90953deb` (tip) entries | missing | this branch's base `9a87143395` missing | Window B `961ba70de9` (the issue's numbers) missing |
| --- | --- | --- | --- | --- |
| English (source) | 38,814 | — | — (37,899) | — (34,514) |
| Arabic | 38,814 | 0 | 0 | 0 |
| Russian | 38,484 | 330 | 330 | 0 |
| French | 38,403 | 411 | 363 | 176 |
| Spanish, Portuguese (Brazil) | 38,420 | 412 each | 364 each | 176 each |
| Hindi, Urdu | 38,189 | 627 each | 579 each | 452 each |
| German, Turkish, Persian, Filipino | 35,381 | 3,450 each | 3,025 each | 9,653 (de, tr), 9,671 (fa, fil) |
| Bengali | 25,772 | 13,042 | 12,303 | 9,671 |
| Malayalam | 7,510 | 31,304 | 30,568 | 28,124 |
| Chinese (Simplified) | 7,497 | 31,317 | 30,581 | 28,106 |
| **Total missing** | | **92,282** | 88,131 | 105,981 |

Oversight keeps its own catalogue (`locales/<code>/oversight.json`): 9,658 entries in English and Arabic, 291 in
Russian, none in the other twelve languages. That is 125,263 missing entries (12 × 9,658 plus Russian's 9,367).

The small gaps in the near-complete languages are mostly on purpose: consent, family-consent and data-hosting texts
that stay in approved English until a native reader signs them off (ACA-2125, the CTO rulings of 29 Nov). The large
gaps are staff surfaces: of the 92,282 missing catalogue entries, 78,959 are under `console`, `ops`, `help`,
`setting` and `marketing`, 8,293 under `mobile`, and 5,030 in the small shared segments. English averages 5.2 words
per entry (203,270 words); the missing catalogue entries hold about 552,000 English words and Oversight's about
57,000 per language.

The issue's table (ACA-2963) was measured on the Window B tip `961ba70de9`, which still carries the catalogue of its
fork point. Development has since grown English by 4,300 keys and translated most of German, Turkish, Persian and
Filipino. The numbers in this ADR are development's.

### Language handling is scattered

Measured on development `9a87143395` unless said otherwise (the issue's inventory, on Window B, gives the post-move
paths):

- **Hard-coded locale lists.** 103 TypeScript files outside the package, tests and catalogues hold a `"en" | "ar"`
  union or similar (76 on Window B with the same grep); `packages/academorix/emails/src/core/i18n.ts` writes out its own
  fifteen-member `EmailLocale`.
- **Home-made Accept-Language parsers.** 10 runtime files read the header with their own code: the edge Worker
  (`workers/platform/edge/src/main.ts`), sites (`apps/sites/sites/src/functions/no-site.function.ts`, `outage.ts`), Oversight (`apps/oversight/src/lib/
  backend.ts`, `packages/oversight/api` routes, transport and spec generator), identity's one-time links,
  ZATCA (`services/pay/commerce/src/modules/zatca/services/fatoora.service.ts`) and the Shopify app.
- **Home-made right-to-left lists.** 20 files on Window B (landing, Ops, Oversight, sites, domain, emails).
- **Words outside the catalogue.** The edge state page (`workers/platform/edge/src/functions/state-page.function.ts`, `PageLang = "en" | "ar"`,
  inline `WORDS`), the outage words copied from sites (`outage-words.json`, fifteen languages), the emails' own
  copy tables (`emails/src/i18n.ts`, fifteen languages, typed `FullCopy`), the sites, docs, Ops website and
  assistant approval word tables (ADR 0084 inventory row 38), and the landing's dictionaries keyed by English text
  (ADR 0068, ACA-2837).
- **No Worker uses the package.** The package's core depends on `intl-messageformat`, the ICU parser and
  `@academorix/domain`; nothing is safe to import into a Worker, so each Worker writes its own words.
- **No negotiation.** The package has no function that picks a language; every surface picks its own way.
- **Fonts.** The brand faces are Barlow / Barlow Condensed (Latin) and Changa / Tajawal (Arabic) (`ui.md`).
  Oversight already loads per-script faces (`apps/oversight/oversight/public/fonts/kit-scripts.css`: Noto Sans Arabic for Urdu,
  because Tajawal lacks ٹ ڈ ڑ ں ے; Vazirmatn for Persian; Noto Sans Devanagari, Bengali and Malayalam; Noto Sans SC in
  101 unicode-range slices); the console lazy-loads Noto Sans SC; the phone loads the Indic faces at start. Nothing
  records which script uses which face, and nothing checks glyph coverage.

## Decision

### 1. One system: `@academorix/i18n` for every runtime, with a new `./edge` entry

There is one i18n package, `packages/figentra/i18n` (`@academorix/i18n`). Every runtime uses it and nothing else
holds a locale list, a direction list, a language parser or a translation table.

| Entry | Runtime | Holds |
| --- | --- | --- |
| `./edge` (new) | Cloudflare Workers, and any code that must not pull Node or a parser | the locale list, `negotiate()`, `dirOf()`, the precompiled-message evaluator, plural rules through `Intl.PluralRules`, number / date formatting through `Intl`, and `formatMoney()`, the only money formatter (section 5.5, agent rule 3); **no dependencies, no `node:` imports, no dynamic code, no `@academorix/domain`** |
| `.` | Encore services, scripts, the email and PDF renderers | everything in `./edge` (re-exported, one implementation) plus the ICU runtime for messages not yet precompiled, the server translator (section 5.3), tenant label overrides |
| `./react`, `./web` | the web shells (console, Ops, Oversight, desktop, landing, sites, help) | the provider, hooks, the language switcher, the fallback mark |
| `./native` | the phone apps | the same bindings for React Native |
| `./definitions`, `./definitions/locales` | everything, types only where possible | the locale definitions and the generated `Locale` type |
| `./check` | CI and scripts | the boundary, coverage and legal-text checks |

**The edge entry's contract.** Gen precompiles every ICU message to a small JSON form at build time (the ICU parser
runs in gen, never at the edge). `./edge` evaluates that form with `Intl` only and loads one JSON file per
(namespace, locale) that the surface's generated loader imports statically, so a Worker bundles exactly the edge
namespaces and nothing else. A build check bundles `./edge` for `workerd` with no Node compatibility and fails on any
import outside the entry, any `node:` specifier, any import of `@academorix/domain` (the edge stays domain-free),
`eval` / `new Function`, or a budget overrun. The same evaluator serves the other entries for precompiled messages,
so a message renders the same on the edge, the server and the client.

**The edge budget: two numbers, one named command.**

| Budget | Measures | Limit | Measured by |
| --- | --- | --- | --- |
| Code | the gzipped code of `./edge` alone: the minified ESM bundle of `src/edge/index.ts` for `workerd` (no Node compatibility, no message data), then `gzip -9` | 6 KiB | `pnpm --filter @academorix/i18n run size:edge` (added in M1; it prints both numbers and fails on either) |
| Data | per Worker: the gzipped precompiled messages that Worker's generated loader imports, all fifteen locales of its edge namespaces together | 24 KiB per Worker (confirmed by the CTO, 1 Dec), recorded per Worker in `packages/figentra/i18n/edge-budget.json`; raising one is a change the CTO reviews | the same command, run against each Worker's dry-run bundle (`wrangler deploy --dry-run --outdir`) |

The data budget is separate on purpose: a Worker that adds a namespace grows its data, never the shared code. M1
adds two tests that run in `workerd` itself (the Workers Vitest pool), not in Node: `Intl.PluralRules` gives every
locale the CLDR categories `definitions/locales.ts` declares, and `Intl.NumberFormat` with `style: "currency"`
formats AED, SAR, QAR, KWD, BHD, OMR, USD and EUR with the expected fraction digits for every locale. A third test
renders every catalogue message in every locale with the ICU runtime (`intl-messageformat`, the `.` entry) and with
the precompiled evaluator from the same sample arguments, and fails on any difference (the parity test).

### 2. One locale list, one generated `Locale` type

`definitions/locales.ts` is the only place that names the fifteen locales and their details:

| Field | Meaning |
| --- | --- |
| `code` | BCP 47: `en`, `ar`, `ru`, `fr`, `es`, `pt-BR`, `hi`, `ur`, `de`, `tr`, `fa`, `fil`, `bn`, `ml`, `zh-Hans` |
| `label`, `nativeLabel` | the English and the native name (the native name is what a picker shows first, `ui.md`) |
| `script` | ISO 15924: `Latn`, `Arab`, `Cyrl`, `Deva`, `Beng`, `Mlym`, `Hans` (section 8 picks the face from it) |
| `dir` | `rtl` for `ar`, `fa`, `ur`; `ltr` for the rest. `dirOf()` reads it; no other list exists |
| `plural` | the CLDR categories the language has (`core/plural-rules.ts`); gen refuses a message with others |
| `formats` | number, date and money defaults per region; **Latin digits by default** for every locale; Arabic-Indic or Persian digits are a per-person setting, never a locale default |
| `aliases` | the tags that map to this locale (section 3) |
| `review` | `native` (a named reader signed the catalogue off) or `machine` (the CTO's sign-off is recorded); written from `readiness.config.json` (section 9.1), never by hand; legal and consent text fails closed on `machine` (section 9) |
| `qa` | `en-XA` (accented, padded) and `ar-XB` (English laid out right to left) are QA pseudo-locales: never in a production picker, never chosen from a header |

Gen writes the `Locale` type from that list as a **written-out union**
(`export type Locale = "en" | "ar" | … | "zh-Hans";`) checked with `satisfies` against the const list. It is never
`(typeof LOCALES)[number]`: the type reaches Encore request and response types (a member's saved language, a
notification's language), and Encore needs a written-out union. `EmailLocale`, `PageLang`, the 103 hand-written
unions and every `"en" | "ar"` become `Locale` or a named subset of it (`RtlLocale`, also generated).

### 3. One way to choose the language: `negotiate()`

```ts
negotiate({
  explicit,        // this request's own choice: a /<locale>/ path prefix (landing, sites), ?lang= on a one-time link
  user,            // the member's saved language (settings, user scope), when signed in
  acceptLanguage,  // the raw Accept-Language header (web), or the device's preferred list (native)
  academy,         // the academy's default language, when the surface belongs to one academy
  available,       // the locales this surface serves (default: all fifteen; an academy site: its published languages)
}): { locale: Locale; dir: "ltr" | "rtl"; source: "explicit" | "user" | "header" | "academy" | "default" }
```

- **Order:** explicit, then the member's saved language, then the browser or device preferences, then the academy's
  default, then English. The first one that resolves to an `available` locale wins. The member's saved choice beats
  the browser on purpose: someone who picked Arabic in settings on an English laptop gets Arabic. (The issue lists
  the browser first; that order would ignore a saved choice on every new device.) **The CTO accepted this order in
  the r2 review (1 Dec): the saved language comes before the browser's.** For server-side messages with no request
  (emails, push, SMS, WhatsApp, PDFs) the inputs are the recipient's saved language, the academy's default, then
  English.
- **Where `academy` comes from (agent rule 10).** Only from the session's tenant: `AuthData` on a service,
  `useTenant()` on a client, or, on an academy host, ADR 0014's host resolution after the membership check (a host
  for an academy the caller does not belong to gives no academy default). A signed-out public academy site uses the
  academy its verified host resolves to (confirmed by the CTO, 1 Dec), the same lookup the site already makes for its
  content. Never a request
  parameter, a cookie, a client-set header or `?lang=`: `?lang=` and a path prefix only ever feed `explicit`.
- **Accept-Language:** parsed per RFC 9110 section 12.5.4: weights (`q`) from 0 to 1, equal weights keep header
  order, `*` matches nothing (the chain continues). `q=0` means "not this one": that locale is struck from the header
  step and from the academy step (confirmed by the CTO, 1 Dec; English, the last resort, is never struck). The header is cut at 1 KiB (at the last
  comma before byte 1,024; the cut range is dropped) and then at 32 ranges; anything malformed is skipped, never
  thrown.
- **Matching a tag:** the exact code, then the alias table, then the language subtag alone. Aliases are written in
  the definitions: `zh`, `zh-CN`, `zh-SG`, `zh-Hans-*` → `zh-Hans`; `pt`, `pt-*` → `pt-BR`; `tl`, `tl-*` → `fil`;
  `ar-*` → `ar`, `fa-*` → `fa`, `ur-*` → `ur`, `en-*` → `en`, and the same for the other languages. `zh-Hant`,
  `zh-Hant-*`, `zh-TW`, `zh-HK` and `zh-MO` match nothing and fall through (Traditional readers are not served
  Simplified text without a decision; revisit when Traditional is added).
- **Traditional before a bare `zh`.** A bare `zh` is ignored when a Traditional range (`zh-Hant*`, `zh-TW`,
  `zh-HK`, `zh-MO`) ranks above it (a higher `q`, or the same `q` earlier in the header): a reader whose first choice
  is Traditional is not given Simplified through the bare tag. A bare `zh` ranked above every Traditional range keeps
  its alias to `zh-Hans`.

**Test vectors.** M1's `negotiate()` tests include at least this table (all fifteen `available`; no saved language
and no academy unless the row says so):

| # | Input | Result | `source` | Why |
| --- | --- | --- | --- | --- |
| 1 | `de;q=0, fr` | `fr` | header | `q=0` strikes German |
| 2 | `ar;q=0`, academy `ar` | `en` | default | `q=0` also strikes the academy step |
| 3 | `*` | `en` | default | `*` matches nothing |
| 4 | `*`, academy `ru` | `ru` | academy | the chain continues past `*` |
| 5 | `ar-AE, en;q=0.5` | `ar` | header | alias `ar-*` |
| 6 | `pt-PT` | `pt-BR` | header | alias `pt-*` (European readers get Brazilian until `pt-PT` exists) |
| 7 | `tl` | `fil` | header | alias `tl` |
| 8 | 1,100 bytes of unknown ranges, then `fr` after byte 1,024 | `en` | default | the 1 KiB cut drops `fr` |
| 9 | 32 unknown ranges, then `de` as the 33rd | `en` | default | the 32-range cap drops `de` |
| 10 | `zh-TW, zh;q=0.8, en;q=0.5` | `en` | header | `zh-TW` matches nothing; the bare `zh` is ignored under a higher Traditional range |
| 11 | `zh;q=0.9, zh-TW;q=0.8` | `zh-Hans` | header | the bare `zh` ranks above Traditional |
| 12 | `zh-Hant-HK` | `en` | default | Traditional falls through |
| 13 | `zh-CN, zh-TW;q=0.9` | `zh-Hans` | header | alias `zh-CN` |
| 14 | saved `ar`, header `en-GB` | `ar` | user | the saved language before the browser's |
| 15 | explicit `fr`, saved `ar` | `fr` | explicit | the request's own choice first |
| 16 | `fr;q=abc, ;;, es` | `es` | header | malformed ranges skipped, never thrown |
- **Pure and edge-safe.** No I/O, no globals; it lives in `./edge` and is re-exported by `.`. The surface reads its
  inputs (header, cookie, session setting, academy row) and hands them in.
- **Where the result goes.** Web sets `<html lang dir>` and `Content-Language`, and `Vary: Accept-Language` where a
  response depends on the header. A server-side message records the language it was rendered in.
- It replaces the 10 home-made parsers and every right-to-left list (`dirOf()` and `isRtlLocale()` stay the only
  direction source).

### 4. Right to left

Direction comes only from the locale definition. Layout uses logical properties (start / end) on web and native;
icons that point (back, forward, progress) mirror, icons that depict (play, a clock, a logo) do not. Text from
another direction inside a sentence is isolated (`isolateAs`, LRI … PDI); an English fallback inside an Arabic,
Persian or Urdu screen keeps its own order. The `ar-XB` pseudo-locale lays English out right to left so the
direction pass runs without reading Arabic. Numbers, phone numbers, IBANs and codes stay left to right inside
right-to-left text.

### 5. Each module owns its words (per-module namespaces)

#### 5.1 The contribution kind is ADR 0084's

Locale namespaces are a contribution kind under ADR 0084 section 10, and this ADR keeps no second list: a module
ships `assets/lang/<locale>/<namespace>.json` next to its code and one `<namespace>.locale.ts` declaration (id,
surfaces, visibility, legal keys); gen writes the catalogue index (`.generated/registries/locale-namespaces.json`)
and one loader per surface. Keys in code are `<namespace>::<path>` through the typed tree. This ADR decides how each
runtime **loads** what the index gives it.

#### 5.2 Loading per runtime

| Runtime | How it loads |
| --- | --- |
| Web shells | the shell's chrome and `public` namespaces for the chosen locale in the first chunk; a route's namespaces load with the route's code (the loader preloads them with the route); a language switch loads the new locale's files before it swaps, so the page never shows keys |
| Phone apps | the chosen locale's namespaces for the app ship in the bundle split per locale and load at start; the other locales load on a switch (over-the-air updates carry new words) |
| Edge Workers | the edge namespaces only, every locale, imported statically by the generated loader (a few KiB per locale); no fetch at request time, so a maintenance page renders when everything else is down |
| Services | the server translator reads the index at start, loads a (namespace, locale) on first use and keeps it for the process's life |
| Emails, PDFs, push, SMS, WhatsApp | through the server translator in the recipient's language (section 6) |

#### 5.3 Public namespaces

The first reviewed `public` list (ADR 0084 section 10.3): `i18n.common` (Save, Cancel and the other shared actions,
status words), `i18n.locales` (the locale names in every language), `errors` (error codes and validation messages,
owned by the error contract's module). A new public namespace is a change to this ADR the CTO reviews.

**The public namespace register.** Every `public` namespace has one row here; a row is added with its
declaration and the CTO's review. Gen names a namespace `<product>.<id>` in the catalogue index.

| Namespace | Index id | Owner (declaration) | Words | Rule |
| --- | --- | --- | --- | --- |
| `errors` | `academorix.errors` | the error contract: `packages/academorix/domain/src/modules/errors/errors.locale.ts`, beside `ERROR_CODES` | `packages/academorix/domain/assets/lang/<locale>/errors.json`, one message per error code (old keys `error.code.<code>`) | new keys need the owning module's review; product-specific words never go in common |
| `common` | `platform.common` | the i18n package: `packages/figentra/i18n/src/modules/common/common.locale.ts` | `packages/figentra/i18n/assets/lang/<locale>/common.json` (old keys `common.<path>`) | new keys need the owning module's review; product-specific words never go in common |

Recorded 2 Dec 2026 (ACA-3070, the CTO's approval under ADR 0084 section 10.3). Both start small (six error
codes and `common.translationPendingReview`); the other `error.code.*` and `common.*` keys move with their
waves (M4 for the error codes). `i18n.locales` gets its row when it is declared. Until each surface's
generated loader carries public namespaces, `@academorix/i18n/definitions/public` adds their words back under
the old dotted keys (the console's catalogue loader reads them from the index).

#### 5.4 Not catalogue words

An academy's own level words (tenant label overrides, runtime data), a record's own per-locale text (a programme or
product name stored per language on the record), and personal data. A name, a date, an amount or a child's detail is
always an ICU argument filled at render time. Model-facing text (an AI tool's description) stays English and is not
a catalogue key (ADR 0084 section 4.1).

#### 5.5 The agent rules this ADR touches (`AGENTS.md`)

- **Rule 10 (tenant and scope from the session).** The academy default `negotiate()` uses comes only from the
  session's tenant (section 3). A message never contains an academy name or a level word ("Branch" and the rest):
  both arrive as ICU arguments, the name from the tenant, the level word from `useScopeLabel()` / the tenant label
  overrides.
- **Rule 2 (sport-agnostic).** Sport words come from `sport()` / `terminology()` in `@academorix/domain` and reach a
  message as ICU arguments. Gen refuses an ICU `select` whose argument is a sport key (`{sport, select, football {…}
  …}`): that would put a sport branch in the catalogue. The glossary (`docs/reviews/lang-native-read/glossary.json`,
  moving with the catalogues) gains a `terminology` section per sport key per locale, so every translator and checker
  uses the same pitch, court, pool and lane words that `terminology()` returns. `./edge` stays domain-free: it never
  imports `@academorix/domain`, and an edge page that needs a sport word takes it as an argument.
- **Rule 4, amended (writes and errors).** The API sends an error as a code and arguments; clients render
  `errors::<code>` from the `errors` namespace in the reader's language and show that in the toast. English server
  prose exists in development only (a `devMessage` the API strips outside the development environment). Migrating
  today's `ApiError` prose to codes is an M4 item; `AGENTS.md` rule 4 is reworded when M4 lands.
- **Rule 3 (money).** `formatMoney()` moves into `./edge` as the only implementation. It takes integer minor units,
  the ISO 4217 currency code and the locale (`formatMoney(amountMinor, currency, locale)`), takes the fraction digits
  from the currency (AED 2, KWD 3), and never takes a float. Today's two implementations take different inputs
  (`packages/academorix/domain/src/core/billing/billing.ts` a `Money`, `packages/figentra/pdf/src/index.ts` `amountMinor` and a
  currency); M1 collapses both into the single `./edge` one (minor-units input), the old two become re-exports of it,
  and M5 removes them (section 12).

### 6. Every surface speaks all fifteen

English is the fallback for a missing entry on every surface, shown as English (never as a key, never empty).

| Surface | Language chosen by | Notes |
| --- | --- | --- |
| Console, Ops (operator), desktop | `negotiate()` with the member's saved language | shell chrome + module namespaces |
| Phone app (family, coach, athlete) | `negotiate()` with the device list and the saved language | the saved language follows the member to every device |
| Oversight (web and phone) | the same | its catalogue moves into the Oversight units (ADR 0084 wave 12) and gets all fifteen |
| Landing (`apps/academorix/landing`) | the path prefix, then the header | ADR 0068's three prerendered and twelve on-demand languages stay; its English-keyed dictionaries become namespaces when ADR 0084 wave 10 moves them; **no Beta label** (amends 0068) |
| Help centre (`apps/academorix/docs`) | the path prefix, then the header | articles per locale; a missing article shows the English one with a notice in the reader's language |
| Academy sites (`apps/sites`) | the path prefix, then the header, within the site's published languages, then the academy default | the academy's own content is its own per-locale text, not catalogue words |
| Edge pages: state page, maintenance (ACA-2928), outage, no-site, status banner (ACA-2938) | `negotiate()` from the header (and the saved-language cookie where the host has one) | through `./edge`; the state page's inline `WORDS` and the copied `outage-words.json` become the edge chrome namespace |
| Emails | the recipient's saved language, the academy default, English | the emails' own `i18n.ts` copy tables become the owning modules' namespaces; one renderer, one direction source |
| PDFs (receipts, invoices, reports, certificates) | the requester's or recipient's language | the ZATCA invoice is always bilingual: Arabic plus the recipient's language (English when the recipient's language is Arabic); embedded fonts (section 8) |
| Push | the recipient's saved language | rendered at send time, ≤ the platform's length; no child name in a lock-screen preview unless the module's rules allow it |
| SMS | the recipient's saved language | the encoding (GSM-7 or UCS-2) is part of the length budget the check enforces per locale |
| WhatsApp templates | the recipient's saved language, among the languages the template is approved in | one template per language at the provider; a missing approval falls back to the English template and is reported |
| Calendar invites | the recipient's saved language | title and description from the module's namespace |
| Notification inbox | the reader's current language | stored as key and arguments, rendered when read, so a language change re-renders old items |
| Errors and validation | the requester's language | the API sends a code and arguments, never prose (development builds only add English `devMessage`); clients render `errors::<code>` (section 5.5, rule 4) |
| Exports (CSV, spreadsheets) | the requester's language for the header row | a machine-readable export keeps stable English column ids |
| The assistant | the member's language | answers in the member's language; approval cards take their words from the approving module's namespace |

A message sent once (email, SMS, push, WhatsApp, PDF) records the locale it was rendered in, so a support case and
the delivery log can show what the person saw.

### 7. Guards

One boundary check, `i18n-boundaries` (in `./check`, run in CI beside ADR 0084's `contribution-boundaries`), with a
ratchet baseline per rule that may only go down and blocks at zero when the migration is done:

| Rule | Fails when |
| --- | --- |
| `i18n-inline-translations` | an object or map outside the package and the generated files holds text keyed by two or more locale codes |
| `i18n-locale-list` | a union, array or set of locale codes is written by hand outside `definitions/` |
| `i18n-accept-language` | code reads the `Accept-Language` header for anything but handing it to `negotiate()` |
| `i18n-rtl-list` | a list of right-to-left languages, or a direction picked from a locale code, outside the package |
| `i18n-literal-string` | user-facing literal text in a surface file; today's `check.mjs` shell scope widened to every surface, including Workers, emails, PDFs and server-side message builders |
| `i18n-hidden-fallback` | a client fallback that hides a missing key in production: `t(key) ?? "…"`, `t(key) \|\| "…"`, a literal `defaultValue`, a `catch` that returns hand-written text, or a key compared with its own output |
| `i18n-arabic-latin-name` | an Arabic catalogue entry writes the product name in Latin letters, or a variant spelling (`Academorix`, `Academorics`, `Akademorix`, `Academoryx` and any case: one pattern, `academ[oa]ri[xks]+`, case-insensitive), in its running text; أكاديموريكس is the only Arabic form (ACA-2947). A host name, an e-mail address or a URL (`academorix.com`) is not running text and passes. Mechanical, in `./check`; it runs on every Arabic entry, including Oversight |
| `i18n-beta-label` | a language is marked Beta anywhere: a `beta` list or flag in `readiness.config.json` or the locale definitions, or the word "Beta" beside a language name in `i18n.locales` or a picker (owner, 19 Nov) |
| `locale-foreign-namespace`, `locale-undeclared` | ADR 0084 section 7: a module reads another module's namespace, or a namespace file has no declaration |

**Missing keys at run time.** In development and CI a key missing from English throws. In production a key missing
from a language renders the English catalogue text (the catalogue's own fallback, visible to the coverage ratchet),
isolated in its direction, and `onMissing` counts it in telemetry by namespace and locale (no key arguments, no
personal data). The `en-XA` pseudo-locale marks every fallback so a screenshot pass shows them.

**CI renders.** Every web shell renders its route list in `en-XA` (catches literal strings, clipping at 30 to 40 per
cent longer text, concatenation) and in `ar-XB` with a screenshot pass (catches direction faults). The phone app runs
the same two locales in its screen tests. The same two passes cover the surfaces outside the shells:

| Surface | What renders | How |
| --- | --- | --- |
| Edge pages | the state page, maintenance, outage, no-site and the status banner, each in `en-XA` and `ar-XB` | Playwright against the Worker run locally (`wrangler dev`) |
| Emails | every template with its sample arguments | Playwright on the rendered HTML |
| PDFs | every document kind with its sample data | the PDF rendered to page images, compared as screenshots |

All of them use Playwright, keep their baselines in the repository
(`packages/figentra/i18n/qa/baselines/<surface>/<locale>/`), and start **non-blocking**: they report in CI until the
CTO turns them blocking.

### 8. Fonts per script

| Script | Locales | Face | Notes |
| --- | --- | --- | --- |
| Latin | en, fr, es, pt-BR, de, tr, fil | Barlow / Barlow Condensed (brand) | latin-ext for Turkish ğ ş ı İ and the accents |
| Cyrillic | ru | **Roboto** (interface and body) and **Roboto Condensed 800, upright** (display and titles) | Barlow and Barlow Condensed have no Cyrillic (the brand kit's faces carry only latin and latin-ext). Roboto is already the Russian face in Oversight (`apps/oversight/oversight/public/fonts/kit-scripts.css`, `ui.md` Oversight row) and in the design book's script table (hub book 5.5). Display follows the non-Latin rule: upright, never italic or capitals. OK with the CTO (1 Dec), pending the owner's look; the brand-checker agent checks it |
| Arabic | ar | Changa / Tajawal (brand) | |
| Arabic (Persian) | fa | Vazirmatn | Persian letters and digits; as Oversight does today |
| Arabic (Urdu) | ur | Noto Sans Arabic (Naskh) | Tajawal lacks ٹ ڈ ڑ ں ے; a Nastaliq face is the native reader's call, later |
| Devanagari | hi | Noto Sans Devanagari | |
| Bengali | bn | Noto Sans Bengali | |
| Malayalam | ml | Noto Sans Malayalam | |
| Han (Simplified) | zh-Hans | Noto Sans SC on web (unicode-range slices); the system face on phones (PingFang SC, Noto Sans CJK SC) | a CJK face is too large to bundle in the app |

**Loading.** The face map lives in the package next to the locale list (`script` → face, weights, fallback stack).
Web self-hosts every face from `@fontsource` packages (no font CDN at run time: privacy and CSP), declares each with
`unicode-range`, preloads only the chosen locale's face, uses `font-display: swap` with a metric-matched fallback
(`size-adjust`, `ascent-override`) so the swap does not move the layout, and loads another script's face only when
text in that script is on the page. The phone bundles the Latin and Arabic brand faces and loads the chosen locale's
other face at start or on a switch, with the system face until it is ready. Emails use per-script system font stacks
(no web fonts in email, `ui.md`). PDFs embed a subset of the script's face per document. Edge pages use system
stacks only (they must render with nothing else up).

**The Cyrillic face, for the owner's look.** Roboto / Roboto Condensed is named now (OK with the CTO, 1 Dec) so
Russian has a named face on every surface, not only Oversight. The brand-checker agent checks it against the brand (weights, the upright display
rule, a Russian page beside an English one in light and dark), and the owner looks at that board before M6. If the
owner turns it down, the next candidate is IBM Plex Sans / IBM Plex Sans Condensed (open licence, Cyrillic in both).

**The face map goes into `ui.md` first.** Agent rule 11 says a needed new pattern is added to `apps/academorix/docs/src/internal/standards/ui.md`
before anyone builds it. The whole script-to-face table above (faces, weights, the upright rule, line heights, the
fallback stacks for email and edge) is added to `ui.md` before M6 starts, as one change the brand-checker passes.

**Checks.** A glyph-coverage test reads every catalogue and fails when a character is not in its script's face (or
in the declared fallback). The font check and the right-to-left check feed the one readiness rule (section 9.1).

### 9. How translations are written and reviewed

- **English is the source.** A new or changed English entry enters every language's queue in the tracker
  (`tracker.mjs sync`).
- **Codex drafts** in batches (200 entries by default) with the glossary, the product terms and the entry's context
  (namespace, surface, length budget). What a batch may carry is fixed by the privacy input rule (section 9.2).
- **Claude checks** every batch before it lands: the same keys and the same ICU arguments (the tracker's `accept`),
  plural categories, the glossary and product terms, Arabic running text writes أكاديموريكس (ACA-2947), tone, the
  length budget, and no personal data. A failed entry goes back to the queue.
- **A native reader** reads Arabic (Qossai) and any other language when a reader is available. Only a native
  sign-off moves a catalogue's `review` mark to `native` and names the reader in `readiness.config.json`. Without a
  reader, a language is `machine` with the CTO's recorded sign-off (section 9.1).
- **Review marks per entry** are the tracker's statuses: waiting, sent, returned, checked (Claude), reviewed
  (native reader), approved. Per catalogue, `review: native | machine` stays the fail-closed switch.
- **Legal and consent text** (the `legal` keys of each namespace, ACA-2125's data-hosting claims, the landing's legal
  keys of ACA-2837, the legal-text detector) shows the approved English in every catalogue whose review is not
  `native` until counsel or a native reader signs that language off. The legal-text tests keep it so.
- **No Beta labels.** A language is either in the picker or not (owner, 19 Nov); `i18n-beta-label` keeps it so.
  A language enters production pickers under the one readiness rule (section 9.1) and nothing else; a gap in its
  coverage shows English through the production fallback (section 7) and is closed by the ratchet (section 10).
- No runtime machine translation of product words: words are translated, checked and committed, never generated on
  request.

#### 9.1 One readiness rule

The same rule decides readiness everywhere: the readiness report, the pickers, the done-when and the translation
track. A language is **ready** when all of these hold:

1. **The font check** passed: the glyph-coverage test is green for its script's face and a person looked at a page
   of it (section 8);
2. **The right-to-left check** passed, for `ar`, `fa` and `ur` only: mirrored layout, numbers, arrows and the face,
   in light and dark;
3. **A review mark**, one of:
   - `native`, with the named reader who signed it off; or
   - `machine`, with the CTO's sign-off recorded in `readiness.config.json` (who, when, the Linear reference).

**All fifteen languages are in the production pickers on day one under this rule.** English is the source; Arabic
goes in as `native` (Qossai); the other thirteen go in as `machine` with the CTO's recorded sign-off once their font
check (and, for Persian and Urdu, the right-to-left check) passes. A `machine` language moves to `native` when a
reader signs it off; its legal text stays English until then (above).

`readiness.config.json` (`packages/figentra/i18n`) takes this shape in M1 (confirmed by the CTO, 1 Dec), replacing
today's `beta`, `readers`,
`rtlChecked`, `rtlSweepNext` and `fontsChecked` lists (no `beta` list survives):

```jsonc
{
  "languages": {
    "ar": {
      "font": { "checked": "2026-12-05", "by": "brand-checker" },
      "rtl": { "checked": "2026-12-05", "by": "Qossai" },
      "review": "native",
      "reader": "Qossai",
    },
    "ru": {
      "font": { "checked": "2026-12-05", "by": "brand-checker" },
      "review": "machine",
      "signOff": { "by": "CTO", "date": "2026-12-05", "ref": "ACA-2963" },
    },
  },
  // legal and consent keys held in approved English, per language (done-when, section 12)
  "legalHeldInEnglish": {
    "ru": { "count": 0, "owner": "<named person>", "due": "2026-12-31" },
  },
}
```

The dates and counts above show the shape only. `readiness.mjs --strict` reads this file and fails on a language in
a production picker that is not ready, on a `machine` mark with no `signOff`, on a `native` mark with no `reader`,
and on a `legalHeldInEnglish` row with no count, owner or date.

#### 9.2 The privacy input rule

The translation track sends **no personal data** to Codex or Claude. A batch carries only, per entry:

- the English entry, its key, its namespace, its surface and its length budget;
- the glossary (product terms and the per-sport terminology, section 5.5).

Nothing else: no record, no screenshot, no fixture, no translation memory with data in it, no arguments' values (an
ICU argument travels as its name, `{athleteName}`, never a value). Before a batch leaves, a **pre-send scan** reads
every field and **fails closed**: a hit holds the whole batch for a person and sends nothing. It hits on:

- an e-mail address or a phone number;
- a date (a calendar date in any common written form; a format pattern such as `DD/MM/YYYY` is allowed by an
  explicit list);
- an `ath_`, `per_` or `usr_` id, or any other person or athlete id prefix the analytics redaction list knows;
- a fixture name: any person name from the fake cast (`packages/academorix/api/src/core/generated/fixtures/`, the design
  cast) appearing in an entry.

So Codex and Claude receive no personal data: English product text, keys and the glossary, nothing about a person.
The scan's list of patterns lives in `./check` beside the legal-text detector and has its own tests.

### 10. The coverage ratchet

The locale-coverage ratchet stays the one coverage gate and reads the catalogue index (ADR 0084 section 10.2)
instead of the flat files:

- **Every target is full.** `partialTargets` becomes empty: all fourteen languages are full targets, apart from the
  legal keys held in English.
- **Scope widens** to every namespace, including the edge, emails, PDFs, push, SMS, WhatsApp templates and
  Oversight.
- **Only down.** Per namespace and locale, the number of missing entries may not rise, except for English entries
  under 7 days old. An entry's age is its **first-seen date in the tracker** (`tracker.mjs sync` records it), not a
  commit date. A removed translation always fails.
- **An expiry opens an item, it does not stop trains.** When a new entry passes 7 days untranslated, the ratchet
  opens (or updates) one Linear item per namespace and locale for the translation track. It does **not** turn
  unrelated trains red: a train fails the ratchet only for a rise its own commits caused.
- **Moves are neutral.** A namespace move changes no language's numbers (ADR 0084's parity check).
- **Readiness.** `readiness.mjs --strict` checks the one readiness rule (section 9.1) for every language in a
  production picker.

### 11. What this ADR does not decide

Which languages come next (Traditional Chinese, Indonesian and others are a product decision), Arabic-Indic digits as
a default (pending the owner), a Nastaliq face for Urdu (the native reader's call), a hosted translation-management
service (the files stay the source of truth; a service may later sync to and from them), and the native readers'
cost and owner for the languages other than Arabic (to be agreed with the owner, section 13).

### 12. Migration (after the Window B merge)

Nothing moves before Window B merges: its move of `locales/` to `assets/lang/` must land first, carrying
development's catalogues (Window B's tip still holds the 34,514-entry catalogue of its fork point; development holds
38,814 with far more translated).

1. **M1, the base.** The `./edge` entry, its build check and `size:edge` (code and data budgets, section 1); the
   `workerd` tests (`Intl.PluralRules`, currency `Intl.NumberFormat`) and the ICU-runtime / precompiled-evaluator
   parity test; `formatMoney()` in `./edge` with the old copies as re-exports; `negotiate()` with its tests (the
   section 3 vector table at least); the generated `Locale` union; the face map; the pre-send privacy scan (section
   9.2); `i18n-boundaries` in ratchet mode with today's counts as the baseline, including `i18n-arabic-latin-name`.
   These do not wait for ADR 0084's waves. M1 also carries these two by name:
   - **The 13-language Beta list goes.** The new `readiness.config.json` shape (section 9.1) replaces `beta` (today
     `hi`, `ur`, `bn`, `ml`, `fil`, `fa`, `ru`, `zh-Hans`, `fr`, `es`, `pt-BR`, `de`, `tr`); the `i18n-beta-label`
     check is added (section 7); and the console's Beta badges are removed: the language menu
     (`apps/academorix/console/src/components/platform/language-menu.tsx`), the academy journey's language choice
     (`apps/academorix/console/src/components/onboarding/academy-journey.tsx`) and the website's Beta confirmation
     (`apps/academorix/console/src/components/website/beta-confirm.tsx`, with its Beta chip and the domain's `betaConfirmed`
     publish question in `packages/academorix/domain/src/core/site/site-language-readiness.ts`).
   - **Rule 3: one `formatMoney()`.** The two implementations (`packages/academorix/domain/src/core/billing/billing.ts`, which
     takes a `Money`, and `packages/figentra/pdf/src/index.ts`, which takes `amountMinor` and a currency) collapse
     into the single `./edge` one, `formatMoney(amountMinor, currency, locale)` with integer minor units in (section
     5.5); the old two become re-exports of it in M1 and are removed in M5.
2. **M2, the edge.** The state page, maintenance (ACA-2928), outage, no-site and status banner (ACA-2938) on
   `./edge` in all fifteen; the edge chrome namespace (ADR 0084 wave E or this step, whichever lands first); the
   edge pages' `en-XA` / `ar-XB` Playwright passes (non-blocking).
3. **M3, one way to choose.** The 10 parsers and the right-to-left lists replaced by `negotiate()` and `dirOf()`;
   the 103 unions replaced by `Locale`; every `academy` input read from the session's tenant (section 3).
4. **M4, server-side text.** Emails, PDFs, push, SMS, WhatsApp templates, calendar invites, errors and export
   headers through the server translator; a sent message records its locale; the emails' copy tables split into
   the owning modules' namespaces as the templates move; **`ApiError` prose migrated to codes and arguments**
   (`errors::<code>`, development-only `devMessage`) and `AGENTS.md` rule 4 reworded; the email and PDF
   `en-XA` / `ar-XB` passes (non-blocking).
5. **M5, the surfaces.** One surface per wave, riding ADR 0084's product waves (no separate words wave): console,
   Ops, phone, Oversight, desktop, landing, sites, help. **Any Beta label left on a surface is removed** in that
   surface's wave, so `i18n-beta-label` reaches zero (the `beta` list and the console's three badges go in M1); the
   old `formatMoney()` re-exports are deleted (rule 3, M1).
6. **M6, fonts.** Before it starts, the face map is in `ui.md` (section 8, agent rule 11). Then the face map on every
   surface (Roboto / Roboto Condensed for Russian once the owner has looked), the glyph-coverage test, the readiness
   records.
7. **MA, the Arabic product name.** A sweep of every existing Arabic entry, 38,814 in the catalogue and 9,658 in
   Oversight (development, 1 Dec), replacing a Latin or variant-spelled product name in running text with
   أكاديموريكس (ACA-2947), checked by Claude and read by the Arabic reader. Measured (read-only, development
   `0538081ba3`, 1 Dec): **482 catalogue and 38 Oversight Arabic entries** carry the Latin name outside a host name
   (candidates; the sweep decides each). The glossary's `keep` entry
   (`docs/reviews/lang-native-read/glossary.json`) that tells readers to keep "Academorix" in Latin inside Arabic is
   fixed in ACA-2947 w17c, not in this step (cross-reference). `i18n-arabic-latin-name` reaches zero with MA. It can
   run as soon as the Window B merge lands, beside M1.
8. **The translation track** (section 13) runs beside the waves (the CTO confirmed r2 on 1 Dec). A namespace move and a
   translation batch for the same keys never ride the same train.

**Done when** all of these hold:

- every surface takes its language from `negotiate()` and its direction from `dirOf()`; every Worker uses `./edge`
  within its code and data budgets;
- `i18n-boundaries` (every rule, including `i18n-arabic-latin-name` and `i18n-beta-label`), `locale-foreign-namespace`
  and `locale-undeclared` block at zero; `partialTargets` is empty and the ratchet covers every namespace;
- **zero missing entries per locale and per namespace**, against the measured targets of **92,282 catalogue
  entries and 125,263 Oversight entries** (development, 1 Dec), with exactly two exceptions:
  - legal and consent keys held in approved English, each language's held keys recorded with a count, an owner and
    a date in `readiness.config.json` (`legalHeldInEnglish`, section 9.1);
  - English entries under 7 days old by their first-seen date in the tracker; an entry past 7 days opens a Linear
    item (section 10) and does not red-gate unrelated trains;
- every language meets the one readiness rule (section 9.1) and all fifteen are in the production pickers;
- Oversight speaks all fifteen; the face map is in `ui.md`; and no language's coverage went down on the way.

### 13. The translation track

The track closes the measured gap: 92,282 catalogue entries and 125,263 Oversight entries, about 1.29 million English
words, in thirteen languages (Arabic has no backlog: 0 missing). The CTO confirmed r2 on 1 Dec; the track starts
after the Window B merge has landed (the catalogues move to `assets/lang/` there), with a tracker sync per language against
development's English first.

**Lanes.** Six lanes in parallel, each at a planned **2,400 entries per hour per lane** (a 200-entry batch of about
1,050 words: about 5 minutes for the Codex draft and 4 for the Claude check, pipelined):

| Lane | Languages | Entries (catalogue + Oversight) | Run at 2,400 / h |
| --- | --- | --- | --- |
| T1 | Malayalam | 40,962 | about 17 h |
| T2 | Chinese (Simplified) | 40,975 | about 17 h |
| T3 | Bengali, Hindi | 32,985 | about 14 h |
| T4 | Persian, Urdu, Russian | 33,090 | about 14 h |
| T5 | German, Turkish, French | 36,285 | about 15 h |
| T6 | Filipino, Spanish, Portuguese (Brazil) | 33,248 | about 14 h |

**About 1.5 days wall-clock** for all six, allowing for plan-limit parking and returned batches.

**Pilot.** Each lane runs a **5-batch pilot** first (1,000 entries). A lane whose pilot runs below half the planned
rate (under 1,200 entries per hour) stops, and the batch size or the lane split is cut again before it goes on.

**Order in every lane.** Within each language: **mobile and auth first** (what families, athletes and anyone
signing in read), **then the staff surfaces** (console, Ops, help, settings, marketing), **then Oversight**.

**Plans and cap.** The track runs within the existing Codex and Claude plans; it buys nothing. A parallel cap holds
it there: at most six lanes, one batch drafting and one batch checking per lane at a time, and a lane parks (it does
not retry in a loop) when a plan limit answers.

**Gates.**

- Per batch: the pre-send privacy scan (section 9.2); the tracker's accept (the same keys, the same ICU arguments);
  the Claude check (plural categories, the glossary and per-sport terminology, product terms, أكاديموريكس in Arabic
  running text, tone, the length budget).
- Per commit: `scripts/check.mjs`, the legal-text tests and detector, `i18n-boundaries`, the coverage ratchet,
  commitlint with `Refs: ACA-2963`; about one commit per lane per 2,000 entries per language, landed in trains.
- Legal and consent text is never translated by the track for a `machine` language (it fails closed, section 9).

**Native readers.** Arabic has one (Qossai). For the other thirteen, the native readers' **cost and owner are to be
agreed with the owner**; until then those languages are `machine` with the CTO's recorded sign-off (section 9.1).

**After the backlog.** One drip lane syncs all fourteen languages daily, so a new English entry is translated well
inside the 7-day window.

## Alternatives considered

1. **A separate edge package** (`@academorix/i18n-edge`). Rejected: two packages drift (two locale lists, two
   evaluators); one package with an entry that has a build check gives the same bundle with one source.
2. **Runtime ICU parsing at the edge** (ship `intl-messageformat` to Workers). Rejected: tens of KiB per Worker and a
   parser on the hot path of a maintenance page; precompiling in gen costs nothing at run time.
3. **i18next, react-intl / FormatJS, Lingui or Paraglide as the system.** Rejected as a switch: the package already
   has typed ICU keys, the fallback mark, the legal-text guards and the tracker; Stackra ADR 0080's layout is what
   Window C converges on. FormatJS stays the parser inside gen.
4. **Browser preferences before the saved language** (the issue's order). Rejected: a saved choice would lose to
   every new browser. The CTO accepted the saved-first order in the r2 review.
5. **Store rendered notification text.** Rejected for the inbox: a language change would leave old items in the old
   language. Sent messages (email, SMS, push, WhatsApp) do record the rendered locale.
6. **Machine translation at request time.** Rejected: legal and consent text must fail closed, quality is unchecked,
   and a request may carry a child's details to a third party.
7. **Google Fonts or another font CDN at run time.** Rejected: a third-party request on every page and a CSP
   exception; `@fontsource` self-hosting gives the same faces.
8. **Serve Simplified Chinese to Traditional readers.** Rejected for now: it reads as foreign; they fall through to
   the academy default or English until Traditional exists.
9. **Keep `partialTargets` for the languages with large gaps.** Rejected: it is why the gate reads green today while
   Malayalam and Chinese miss 80 per cent of the catalogue.
10. **A Beta label until a native read** (the hub book's 18 Oct rule, ADR 0068). Rejected by the owner on 19 Nov; the
    one readiness rule (section 9.1) replaces it with a recorded `machine` sign-off.
11. **Expired 7-day entries red-gate every train.** Rejected in r2: one late translation would stop unrelated work;
    the expiry opens a Linear item for the track instead.
12. **Send records or screenshots to the drafting model for context.** Rejected: the track sends English text, keys
    and the glossary only (section 9.2).

## Consequences

- One locale list, one parser, one direction source: adding a language is one definitions entry, its catalogues,
  its face and its readiness record.
- Workers can speak fifteen languages without a parser and within a small budget; the maintenance and status pages
  read the same words as the product.
- Every guard starts as a ratchet, so the waves can move without a flag day; the counts fall to zero by the end.
- Server-side messages render in the recipient's language and record it, which support and the delivery log need.
- The gate gets stricter: with every language a full target, a new English entry has one week to be translated.
  This puts a steady load on the translation track; the track's lanes are sized for the backlog and then the drip.
  An expired entry opens a Linear item and never stops an unrelated train.
- Fonts add bytes on first load for the non-Latin, non-Arabic scripts on web; unicode-range slicing and per-locale
  preload keep it to the face the page needs.
- Cost: the build is six steps after Window B plus the Arabic name sweep; the translation track (92,282 catalogue
  entries and 125,263 Oversight entries, section 13) is the larger cost, run within the existing Codex and Claude
  plans; the native readers' cost for the languages other than Arabic is open with the owner.
- Codex and Claude never receive personal data from the track (section 9.2).
- Russian gets a named face (Roboto / Roboto Condensed) on every surface, pending the owner's look.

## Revival trigger

Revisit if a surface cannot run the `./edge` evaluator (a runtime without `Intl.PluralRules`), if Window C's
`#stackra/i18n` changes the catalogue layout or the key form, if a language that needs a script not in section 8 is
added, or if the owner decides Arabic-Indic digits by default.
