# 0068 — Landing languages: fifteen, three prerendered, twelve served from static dictionaries

- Status: Proposed. Renumbered on 2026-11-18 from 0051 (a duplicate of the path A ADR 0051, service and package structure) by owner decision; the landing set is now 0067 to 0070.
- Date: 2026-11-16
- Deciders: the owner (15 Nov 2026 night: "translate 15 lang … most common ones"; 16 Nov 2026: fifteen languages at launch, marked Beta on every screen, the rest of the language job deferred until everything else is finished); Claude (design)
- Builds on: ADR 0067; `.claude/worktrees/LANGUAGES-15.md` (the design lane's plan: which fifteen, type per script)
- Related: `PAGE-TYPES.md` sections 24 and 25, `apps/academorix/docs/src/internal/standards/ui.md` 5g.9

## Context

The shared `@academorix/i18n` package serves the product in three languages (en, ar, ru). The landing is the one surface
that must reach families in more languages. The owner asked for fifteen. Constraints found in the code:

- The Worker bundle is already large (about 15 MB gzip when the landing session measured it on 16 Nov; re-measure
  before relying on the figure) and Cloudflare caps a Worker's size. Twelve more dictionaries as TypeScript would
  put about 16 MB of strings into it.
- Pages are prerendered (OpenNext, KV cache). Prerendering fifteen languages multiplies build time and cache size by five.
- Arabic and Russian already have hand-written TypeScript dictionaries, copy tables, Open Graph cards and Arabic-only rules.
- Urdu and Persian are right to left; Hindi, Bengali, Malayalam and Chinese need their own type and a taller line.

## Decision

**Locales.** `lib/i18n/locale.ts` owns the landing's list of fifteen: `en ar hi ur bn ml fil fa ru zh-hans fr es pt-br de tr`.
It is deliberately larger than `@academorix/i18n` (en, ar, ru and QA pseudo-locales); nobody should "fix" the difference.
English is served unprefixed (a `beforeFiles` rewrite maps `/pricing` to `/en/pricing`, and `/en/...` redirects
permanently); every other language has its own lowercase prefix (`/ar`, `/zh-hans`, `/pt-br`). The list is repeated in
`next.config.mjs` (it cannot import TypeScript); `scripts/locale-table.test.mjs` keeps the two equal.

**Beta.** Every language except English and Arabic carries `beta: true` in `LOCALE_META` (Russian included): the
language picker shows a Beta chip and the site never claims a native reader has read it. A language leaves Beta when
the owner's native reader has approved it (owner, 16 Nov).

**Prerender three, serve twelve.** `generateStaticParams` lists only `en`, `ar`, `ru` (`PRERENDERED_LOCALES`); the
other twelve (`ASSET_LOCALES`) render on demand (`dynamicParams = true`) and are cached. Right-to-left languages are
`ar`, `ur`, `fa`; each locale has `dir`, `htmlLang`, `ogLocale` and a script group.

**Dictionaries as static assets.** The twelve dictionaries are `public/i18n/<code>.json` (`{ strings, marks }`, about
16 MB together), written by `scripts/land-i18n-assemble.mjs` from a translation run. `lib/marketing/content/dictionaries.ts`
reads one on the first render of its language (the Worker's `ASSETS` binding on Cloudflare, the disk under
`next dev`), keeps it in memory for the isolate, and never imports it, so it is not in the bundle. A failed read answers
`null` and is retried after 60 seconds. Arabic and Russian stay TypeScript dictionaries (`content/ar`, `content/ru`).

**Exact-string dictionaries, English fallback.** A translation is looked up by the English string (`translate.ts`);
technical fields are never translated. A string a dictionary lacks stays English with no error and, for the twelve
Beta languages, no notice. The assembler writes an entry only when placeholders, markup, links and numbers survive
and digits stay Latin; skipped entries are reported. Hand-written copy tables (small label tables, photo captions,
Open Graph cards) exist for `en`, `ar`, `ru`; the others read the English entry (`copyLocale`). The on-demand
languages share the English Open Graph and Twitter cards (redirects in `next.config.mjs`).

**Type per script.** `styles/land/scripts.css` keys font stacks on `html[lang]`: Latin Barlow, Arabic Tajawal and Changa,
Cyrillic Roboto, and named families for Urdu, Persian, Devanagari, Bengali, Malayalam and Chinese. Those five script
groups are not self-hosted yet: the device's own copy is used (`fonts.css` lists the `@fontsource` packages to add).
Closing that gap is a follow-up and breaks the "fonts are self-hosted" rule until done.

**Price region is independent of language.** A language never picks the amount: the currency is the visitor's choice,
else their market from `CF-IPCountry`, else a default of AED on Arabic pages and USD on every other
(`prices/currency.ts`, `util/preferences/currency.ts`); prices print with the code and Latin digits in every language.

**Sanity import.** The twelve languages are served from the assets above. Moving them into Sanity is one import file
per language, run by the owner after the landing is live on dev; that and the remaining translation, the per-language
consistency review, frame dictionaries and native readers are the deferred language job (owner, 16 Nov).

## Consequences

- No Worker bundle growth for twelve languages; the cost is one asset read per language per isolate and about 16 MB of
  static assets per deploy.
- A missing translation is invisible to a visitor (English), so quality is tracked by the assembler's report and
  `scripts/land-i18n.mjs`, not by errors. Translations are about 90 percent complete per language at the time of writing.
- Product frames (ADR 0069) show the text of the canvas board they were captured from (three are right-to-left
  captures); they are not translated per language until frame dictionaries exist, which `PAGE-TYPES.md` section 25 requires
  for Arabic and the deferred language job covers for the rest.
- Adding a language is a table row in two files, a script group, an asset and a Beta flag.
- Content editors work in English, Arabic and Russian in Sanity; the other twelve are not editable there until the import.

## Alternatives considered

- **All fifteen as TypeScript dictionaries, prerendered.** Exceeds the Worker size limit and multiplies the build.
- **Machine translation at request time.** Unreviewed output on a public page, a runtime dependency and cost; rejected.
- **A path-free locale (cookie or `Accept-Language`).** Breaks caching and search indexing; rejected for prefixed URLs.
- **Putting the twelve straight into Sanity now.** Chosen later; the owner defers the job and wants to run each import.

## Update 17 Nov 2026

What changed on the second branch. Facts only; the decision above stands and the status line is unchanged.

- **The twelve dictionaries are at 100 percent.** `public/i18n/<code>.json` held 10,496 strings each on 16 Nov (the 17 Nov delta added 56 present-tense and family strings to each; `node --experimental-transform-types scripts/land-i18n-missing.mjs --lang all` in `apps/web` prints the current counts per language) (about 19 MB for the twelve, up from about 90 percent complete), translated and given a consistency pass per language (unified terms, register, a spot read of high-stakes text). The checker reports 0 errors. What stays open is unchanged: native readers (the Beta flags stay), frame dictionaries (frames show the board's English text) and the Sanity imports. A changed English string falls back to English until a translation delta is merged.
- **Studio seed per language.** `apps/studio/env.ts` `LANGUAGES` lists all fifteen (Russian and the eleven others marked `beta`; the desk shows English, Arabic and Russian first and the rest under "More languages (Beta)"). `pnpm --filter @academorix/studio seed` writes one `landing-<code>-full.ndjson` for each of the thirteen non-English languages from the same dictionaries the site renders, then `landing-translation-metadata.ndjson` (imported last with `--replace`). The seed prints coverage per language and fails only on a broken placeholder or price token in a Beta language. The owner still runs the imports.
- **Ops and the website service cover all fifteen** for page-level status (see ADR 0070). The list is kept equal in `LOCALE_META`, `next.config.mjs`, `WEBSITE_LOCALES`, `SITE_LOCALES`, the Studio `LANGUAGES` and the Ops `site-languages.ts` (parity tests in `scripts/locale-table.test.mjs`, `services/platform/website/locales.test.ts`, `apps/operator/src/lib/website/site-languages.test.ts`).
- Fonts for Devanagari, Bengali, Malayalam, Han and the Urdu and Persian Arabic faces are still not self-hosted (build lane ask); those pages use the device's own face.
