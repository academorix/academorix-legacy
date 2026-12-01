# 0085 — One i18n system for every surface: one package with an edge entry, one locale list, one `negotiate()`, module namespaces, every surface in fifteen languages

- Status: Proposed (ACA-2963). Nothing is built, moved or translated by this ADR. The build starts after the Window B
  merge (section 12); the translation track starts only after this ADR is approved (it is proposed in the lane report,
  not here)
- Date: 2026-12-01
- Deciders: the owner (1 Dec 2026: "We are serving 15 languages. We need a full-fledged system, with the i18n package
  and everything, on day 1."; 19 Nov: languages carry no "Beta" label); the CTO (brief, 1 Dec ~08:45Z: the edge
  entry, `negotiate()`, module namespaces, every surface, the boundary guard, fonts per script, the translation flow,
  the ratchet, migration after Window B); drafted by Claude
- Builds on: ADR 0084 ("Module contribution points", section 10 "Locale namespaces"; on
  `docs/adr-ai-per-module-2026-12-01`, not yet on development), ADR 0068 (landing languages, amended here),
  ADR 0014 (academy hosts), ADR 0050 (the action catalogue and its error codes), ADR 0054 (assistant approval cards),
  ACA-2125 and ACA-2837 (legal and consent text stays in its approved language until a native reader signs it off),
  ACA-2947 (Arabic writes أكاديموريكس), ACA-2928 (maintenance page), ACA-2938 (status banner), ACA-2354 / ACA-2331
  (the translation tracker and language readiness), the locale-coverage ratchet (train 22d,
  `tools/scripts/locale-coverage-baseline.mjs`), `docs/standards/ui.md` (type, RTL), `docs/standards/repo-layout.md`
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
English keys a language lacks. The locale-coverage ratchet (`node tools/scripts/locale-coverage-baseline.mjs`, run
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
  union or similar (76 on Window B with the same grep); `packages/academorix/emails/src/i18n.ts` writes out its own
  fifteen-member `EmailLocale`.
- **Home-made Accept-Language parsers.** 10 runtime files read the header with their own code: the edge Worker
  (`apps/edge/src/index.ts`), sites (`apps/sites/lib/no-site.ts`, `outage.ts`), Oversight (`apps/oversight/src/lib/
  backend.ts`, `packages/academorix/oversight-api` routes, transport and spec generator), identity's one-time links,
  ZATCA (`services/money/commerce/zatca/fatoora.ts`) and the Shopify app.
- **Home-made right-to-left lists.** 20 files on Window B (landing, Ops, Oversight, sites, domain, emails).
- **Words outside the catalogue.** The edge state page (`apps/edge/src/state-page.ts`, `PageLang = "en" | "ar"`,
  inline `WORDS`), the outage words copied from sites (`outage-words.json`, fifteen languages), the emails' own
  copy tables (`emails/src/i18n.ts`, fifteen languages, typed `FullCopy`), the sites, docs, Ops website and
  assistant approval word tables (ADR 0084 inventory row 38), and the landing's dictionaries keyed by English text
  (ADR 0068, ACA-2837).
- **No Worker uses the package.** The package's core depends on `intl-messageformat`, the ICU parser and
  `@academorix/domain`; nothing is safe to import into a Worker, so each Worker writes its own words.
- **No negotiation.** The package has no function that picks a language; every surface picks its own way.
- **Fonts.** The brand faces are Barlow / Barlow Condensed (Latin) and Changa / Tajawal (Arabic) (`ui.md`).
  Oversight already loads per-script faces (`apps/oversight/public/fonts/kit-scripts.css`: Noto Sans Arabic for Urdu,
  because Tajawal lacks ٹ ڈ ڑ ں ے; Vazirmatn for Persian; Noto Sans Devanagari, Bengali and Malayalam; Noto Sans SC in
  101 unicode-range slices); the console lazy-loads Noto Sans SC; the phone loads the Indic faces at start. Nothing
  records which script uses which face, and nothing checks glyph coverage.

## Decision

### 1. One system: `@academorix/i18n` for every runtime, with a new `./edge` entry

There is one i18n package, `packages/figentra/i18n` (`@academorix/i18n`). Every runtime uses it and nothing else
holds a locale list, a direction list, a language parser or a translation table.

| Entry | Runtime | Holds |
| --- | --- | --- |
| `./edge` (new) | Cloudflare Workers, and any code that must not pull Node or a parser | the locale list, `negotiate()`, `dirOf()`, the precompiled-message evaluator, plural rules through `Intl.PluralRules`, number / date / money formatting through `Intl`; **no dependencies, no `node:` imports, no dynamic code** |
| `.` | Encore services, scripts, the email and PDF renderers | everything in `./edge` (re-exported, one implementation) plus the ICU runtime for messages not yet precompiled, the server translator (section 5.3), tenant label overrides |
| `./react`, `./web` | the web shells (console, Ops, Oversight, desktop, landing, sites, help) | the provider, hooks, the language switcher, the fallback mark |
| `./native` | the phone apps | the same bindings for React Native |
| `./definitions`, `./definitions/locales` | everything, types only where possible | the locale definitions and the generated `Locale` type |
| `./check` | CI and scripts | the boundary, coverage and legal-text checks |

**The edge entry's contract.** Gen precompiles every ICU message to a small JSON form at build time (the ICU parser
runs in gen, never at the edge). `./edge` evaluates that form with `Intl` only and loads one JSON file per
(namespace, locale) that the surface's generated loader imports statically, so a Worker bundles exactly the edge
namespaces and nothing else. Its code budget is 6 KiB gzip; a build check bundles `./edge` for `workerd` with no
Node compatibility and fails on any import outside the entry, any `node:` specifier, `eval` / `new Function`, or a
budget overrun. The same evaluator serves the other entries for precompiled messages, so a message renders the same
on the edge, the server and the client.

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
| `review` | `native` (a named reader signed the catalogue off) or `machine`; legal and consent text fails closed on `machine` (section 9) |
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
  the browser first; that order would ignore a saved choice on every new device.) For server-side messages with no
  request (emails, push, SMS, WhatsApp, PDFs) the inputs are the recipient's saved language, the academy's default,
  then English.
- **Accept-Language:** parsed per RFC 9110 section 12.5.4: weights (`q`) from 0 to 1, `q=0` means "not this one",
  `*` matches nothing (the chain continues), equal weights keep header order. The header is capped at 1 KiB and 32
  ranges; anything malformed is skipped, never thrown.
- **Matching a tag:** the exact code, then the alias table, then the language subtag alone. Aliases are written in
  the definitions: `zh`, `zh-CN`, `zh-SG`, `zh-Hans-*` → `zh-Hans`; `pt`, `pt-*` → `pt-BR`; `tl`, `tl-*` → `fil`;
  `ar-*` → `ar`, `fa-*` → `fa`, `ur-*` → `ur`, `en-*` → `en`, and the same for the other languages. `zh-Hant`,
  `zh-TW`, `zh-HK` and `zh-MO` match nothing and fall through (Traditional readers are not served Simplified text
  without a decision; revisit when Traditional is added).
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

#### 5.4 Not catalogue words

An academy's own level words (tenant label overrides, runtime data), a record's own per-locale text (a programme or
product name stored per language on the record), and personal data. A name, a date, an amount or a child's detail is
always an ICU argument filled at render time. Model-facing text (an AI tool's description) stays English and is not
a catalogue key (ADR 0084 section 4.1).

### 6. Every surface speaks all fifteen

English is the fallback for a missing entry on every surface, shown as English (never as a key, never empty).

| Surface | Language chosen by | Notes |
| --- | --- | --- |
| Console, Ops (operator), desktop | `negotiate()` with the member's saved language | shell chrome + module namespaces |
| Phone app (family, coach, athlete) | `negotiate()` with the device list and the saved language | the saved language follows the member to every device |
| Oversight (web and phone) | the same | its catalogue moves into the Oversight units (ADR 0084 wave 12) and gets all fifteen |
| Landing (`apps/web`) | the path prefix, then the header | ADR 0068's three prerendered and twelve on-demand languages stay; its English-keyed dictionaries become namespaces when ADR 0084 wave 10 moves them; **no Beta label** (amends 0068) |
| Help centre (`apps/docs`) | the path prefix, then the header | articles per locale; a missing article shows the English one with a notice in the reader's language |
| Academy sites (`apps/sites`) | the path prefix, then the header, within the site's published languages, then the academy default | the academy's own content is its own per-locale text, not catalogue words |
| Edge pages: state page, maintenance (ACA-2928), outage, no-site, status banner (ACA-2938) | `negotiate()` from the header (and the saved-language cookie where the host has one) | through `./edge`; the state page's inline `WORDS` and the copied `outage-words.json` become the edge chrome namespace |
| Emails | the recipient's saved language, the academy default, English | the emails' own `i18n.ts` copy tables become the owning modules' namespaces; one renderer, one direction source |
| PDFs (receipts, invoices, reports, certificates) | the requester's or recipient's language | the ZATCA invoice is always bilingual: Arabic plus the recipient's language (English when the recipient's language is Arabic); embedded fonts (section 8) |
| Push | the recipient's saved language | rendered at send time, ≤ the platform's length; no child name in a lock-screen preview unless the module's rules allow it |
| SMS | the recipient's saved language | the encoding (GSM-7 or UCS-2) is part of the length budget the check enforces per locale |
| WhatsApp templates | the recipient's saved language, among the languages the template is approved in | one template per language at the provider; a missing approval falls back to the English template and is reported |
| Calendar invites | the recipient's saved language | title and description from the module's namespace |
| Notification inbox | the reader's current language | stored as key and arguments, rendered when read, so a language change re-renders old items |
| Errors and validation | the requester's language | the API sends a code and arguments, never prose; clients render from `errors` |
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
| `locale-foreign-namespace`, `locale-undeclared` | ADR 0084 section 7: a module reads another module's namespace, or a namespace file has no declaration |

**Missing keys at run time.** In development and CI a key missing from English throws. In production a key missing
from a language renders the English catalogue text (the catalogue's own fallback, visible to the coverage ratchet),
isolated in its direction, and `onMissing` counts it in telemetry by namespace and locale (no key arguments, no
personal data). The `en-XA` pseudo-locale marks every fallback so a screenshot pass shows them.

**CI renders.** Every web shell renders its route list in `en-XA` (catches literal strings, clipping at 30 to 40 per
cent longer text, concatenation) and in `ar-XB` with a screenshot pass (catches direction faults). The phone app runs
the same two locales in its screen tests.

### 8. Fonts per script

| Script | Locales | Face | Notes |
| --- | --- | --- | --- |
| Latin | en, fr, es, pt-BR, de, tr, fil | Barlow / Barlow Condensed (brand) | latin-ext for Turkish ğ ş ı İ and the accents |
| Cyrillic | ru | the brand Latin face where its build carries Cyrillic; otherwise a matched sans chosen in the font wave | the glyph check decides |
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

**Checks.** A glyph-coverage test reads every catalogue and fails when a character is not in its script's face (or
in the declared fallback). `readiness.config.json` records each language's font check, right-to-left check (ar, fa,
ur) and named reader; a language is ready only with all three.

### 9. How translations are written and reviewed

- **English is the source.** A new or changed English entry enters every language's queue in the tracker
  (`tracker.mjs sync`).
- **Codex drafts** in batches (200 entries by default) with the glossary, the product terms and the entry's context
  (namespace, surface, length budget).
- **Claude checks** every batch before it lands: the same keys and the same ICU arguments (the tracker's `accept`),
  plural categories, the glossary and product terms, Arabic running text writes أكاديموريكس (ACA-2947), tone, the
  length budget, and no personal data. A failed entry goes back to the queue.
- **A native reader** reads Arabic (Qossai) and any other language when a reader is available. Only a native
  sign-off moves a catalogue's `review` mark to `native` and names the reader in `readiness.config.json`.
- **Review marks per entry** are the tracker's statuses: waiting, sent, returned, checked (Claude), reviewed
  (native reader), approved. Per catalogue, `review: native | machine` stays the fail-closed switch.
- **Legal and consent text** (the `legal` keys of each namespace, ACA-2125's data-hosting claims, the landing's legal
  keys of ACA-2837, the legal-text detector) shows the approved English in every catalogue whose review is not
  `native` until counsel or a native reader signs that language off. The legal-text tests keep it so.
- **No Beta labels.** A language is either in the picker or not (owner, 19 Nov). A language enters production
  pickers when its coverage of the surface's namespaces is complete apart from the legal keys and its readiness
  checks pass.
- No runtime machine translation of product words: words are translated, checked and committed, never generated on
  request.

### 10. The coverage ratchet

The locale-coverage ratchet stays the one coverage gate and reads the catalogue index (ADR 0084 section 10.2)
instead of the flat files:

- **Every target is full.** `partialTargets` becomes empty: all fourteen languages are full targets, apart from the
  legal keys held in English.
- **Scope widens** to every namespace, including the edge, emails, PDFs, push, SMS, WhatsApp templates and
  Oversight.
- **Only down.** Per namespace and locale, the number of missing entries may not rise, except for English entries
  added in the last 7 days (a new English entry gives the translation track one week; after that its absence fails
  like any other). A removed translation always fails.
- **Moves are neutral.** A namespace move changes no language's numbers (ADR 0084's parity check).
- **Readiness.** `readiness.mjs --strict` stays the gate for a language's entry into the production pickers.

### 11. What this ADR does not decide

Which languages come next (Traditional Chinese, Indonesian and others are a product decision), Arabic-Indic digits as
a default (pending the owner), a Nastaliq face for Urdu (the native reader's call), a hosted translation-management
service (the files stay the source of truth; a service may later sync to and from them), and the translation track's
lanes, order, run time and cost (the lane report proposes them for approval).

### 12. Migration (after the Window B merge)

Nothing moves before Window B merges: its move of `locales/` to `assets/lang/` must land first, carrying
development's catalogues (Window B's tip still holds the 34,514-entry catalogue of its fork point; development holds
38,814 with far more translated).

1. **M1, the base.** The `./edge` entry and its build check; `negotiate()` with its tests (q-values, aliases,
   caps, the order); the generated `Locale` union; the face map; `i18n-boundaries` in ratchet mode with today's
   counts as the baseline. These do not wait for ADR 0084's waves.
2. **M2, the edge.** The state page, maintenance (ACA-2928), outage, no-site and status banner (ACA-2938) on
   `./edge` in all fifteen; the edge chrome namespace (ADR 0084 wave E or this step, whichever lands first).
3. **M3, one way to choose.** The 10 parsers and the right-to-left lists replaced by `negotiate()` and `dirOf()`;
   the 103 unions replaced by `Locale`.
4. **M4, server-side text.** Emails, PDFs, push, SMS, WhatsApp templates, calendar invites, errors and export
   headers through the server translator; a sent message records its locale; the emails' copy tables split into
   the owning modules' namespaces as the templates move.
5. **M5, the surfaces.** One surface per wave, riding ADR 0084's product waves (no separate words wave): console,
   Ops, phone, Oversight, desktop, landing, sites, help.
6. **M6, fonts.** The face map on every surface, the glyph-coverage test, the readiness records.
7. **The translation track** runs beside the waves once approved: staff surfaces first, then Oversight, then the
   rest. A namespace move and a translation batch for the same keys never ride the same train.

**Done when:** every surface takes its language from `negotiate()` and its direction from `dirOf()`; every Worker
uses `./edge`; `i18n-boundaries`, `locale-foreign-namespace` and `locale-undeclared` block at zero; `partialTargets`
is empty and the ratchet covers every namespace; every language has its font check, right-to-left check where it
applies, and a named reader or a recorded `machine` mark; Oversight speaks all fifteen; and no language's coverage
went down on the way.

## Alternatives considered

1. **A separate edge package** (`@academorix/i18n-edge`). Rejected: two packages drift (two locale lists, two
   evaluators); one package with an entry that has a build check gives the same bundle with one source.
2. **Runtime ICU parsing at the edge** (ship `intl-messageformat` to Workers). Rejected: tens of KiB per Worker and a
   parser on the hot path of a maintenance page; precompiling in gen costs nothing at run time.
3. **i18next, react-intl / FormatJS, Lingui or Paraglide as the system.** Rejected as a switch: the package already
   has typed ICU keys, the fallback mark, the legal-text guards and the tracker; Stackra ADR 0080's layout is what
   Window C converges on. FormatJS stays the parser inside gen.
4. **Browser preferences before the saved language** (the issue's order). Rejected: a saved choice would lose to
   every new browser.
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

## Consequences

- One locale list, one parser, one direction source: adding a language is one definitions entry, its catalogues,
  its face and its readiness record.
- Workers can speak fifteen languages without a parser and within a small budget; the maintenance and status pages
  read the same words as the product.
- Every guard starts as a ratchet, so the waves can move without a flag day; the counts fall to zero by the end.
- Server-side messages render in the recipient's language and record it, which support and the delivery log need.
- The gate gets stricter: with every language a full target, a new English entry has one week to be translated.
  This puts a steady load on the translation track; the track's lanes are sized for the backlog and then the drip.
- Fonts add bytes on first load for the non-Latin, non-Arabic scripts on web; unicode-range slicing and per-locale
  preload keep it to the face the page needs.
- Cost: the build is six steps after Window B; the translation track (about 92,000 catalogue entries and 125,000
  Oversight entries, measured above) is the larger cost, proposed separately.

## Revival trigger

Revisit if a surface cannot run the `./edge` evaluator (a runtime without `Intl.PluralRules`), if Window C's
`#stackra/i18n` changes the catalogue layout or the key form, if a language that needs a script not in section 8 is
added, or if the owner decides Arabic-Indic digits by default.
