# @academorix/cms

Sanity Studio **v6** (`sanity` 6.16) for the Academorix landing site (`apps/academorix/landing`). Standalone
workspace. Needs Node ≥ 22.12.

|                    |                                                                                            |
| ------------------ | ------------------------------------------------------------------------------------------ |
| Project            | **Academorix Web** — id `8h1qe8ww` (public config)                                         |
| Dataset            | `production`                                                                               |
| Studio dev         | http://localhost:3333                                                                      |
| Landing preview    | http://localhost:3100 (Presentation tool)                                                  |
| CORS (already set) | `:3333` Studio (credentials) · `:3100` landing (credentials) · `:3200` console (read-only) |

No token or secret lives in this repo. Values are set by a human (see [Secrets](#secrets)).

## Layout

```text
sanity.config.ts        structure + presentation + document i18n (15 languages) + vision
sanity.cli.ts           api, deployment, typegen config
env.ts                  project id, dataset, the fifteen languages (LANGUAGES), preview origin
structure.ts            desk: Pages · Sports · Solutions · Resources · Legal (per language: EN, AR, RU, then "More languages (Beta)") · Settings (singletons)
src/functions/presentation/resolve.function.ts document → landing URL (mirrors pathOf() in the landing)
schemaTypes/
  documents/            page, sport, solution, resource, legal, navigation (+ nav menu / featured rails), site-settings.ts,
                        library.ts (post, caseStudy, template, webinar, changelogEntry, helpArticle + richText)
  sections/             every page-builder section (core, home, sports, safety, ai, solutions, pricing, library)
  objects/              seo, accessibleImage (hotspot + alt), linkRef, ctaLink, priceTable, cells, navItem…
  helpers.ts, lists.ts  field builders; option lists mirroring the TS literal unions
scripts/seed.ts         fallback snapshot → seed/*.ndjson (EN, EN changes, one full file per other language, translation links, library, case-study drafts) with offline validation
scripts/case-study-drafts.ts  illustrative case-study drafts (never published; own seed file, `drafts.` ids)
scripts/validate.ts     Studio validation rules run offline (required, min/max, regex, custom)
scripts/extract-schema.ts  offline schema.json for typegen
```

The schemas mirror the landing's TS content model (`apps/academorix/landing/src/constants/marketing/content/schema/*.ts`)
field for field. Where Sanity cannot store a TS shape directly, a small value object stands in and
`apps/academorix/landing/src/functions/sanity/normalize.function.ts` converts it back:

| TS                                                       | Sanity                                                                |
| -------------------------------------------------------- | --------------------------------------------------------------------- |
| `ComparisonCell` / `PricingCell` (`"yes"` or `{ text }`) | `comparisonCell` / `pricingCell { verdict, text }`                    |
| `table.rows: string[][]`                                 | `tableRow { cells[] }`                                                |
| `PriceTable \| null`                                     | `priceTable` (absent = null)                                          |
| `NavMenu.featured` union                                 | `featured[]` (max 1) of `navFeaturedAi/Preview/WhatsNew/Trust/Engine` |
| `slug: string`                                           | `slug { current }` (projected back in GROQ)                           |

**Changing the model:** change the TS type in the landing, the matching schema here, then run
the seed (it fails on any field the schema doesn't declare) and typegen.

## Localisation

Document-level i18n via `@sanity/document-internationalization`, **fifteen languages** (`env.ts`
`LANGUAGES`; owner decision of 16 Nov 2026): `en` (base), `ar`, `ru`, `hi`, `ur`, `bn`, `ml`, `fil`,
`fa`, `zh-hans`, `fr`, `es`, `pt-br`, `de`, `tr`. A document's hidden `language` field holds the
landing's lowercase URL prefix (`zh-hans`, `pt-br`), which is what the landing's
`coalesce(language, "en") == $language` queries match. Titles are in the language's own script plus the
English name. The Translations menu creates a translation of any page-builder or library document;
slugs are unique per type **and** language. `navigation` and `siteSettings` are singletons with one
fixed id per language (`navigation-en`, `navigation-ar`, `siteSettings-zh-hans`…), pinned under
**Settings**. With fifteen languages each desk group lists English, Arabic and Russian, then
**More languages (Beta)** with the twelve others.

The landing serves a translation from the dataset when one exists. Without one it shows, for
Arabic and Russian, the English document marked pending; for the twelve others the English document
translated by the dictionary in `apps/academorix/landing/public/i18n/<code>.json` (strings it lacks stay English: the
language is **Beta** until a native reader signs it). The `translationPending` switch shows a notice:
"translation pending" on a partial translation, and "draft translation — English prevails" on legal
documents. Ids that look like `page-home-ar`, `page-home-zh-hans`, `translation-metadata-page-home`.

**Legal pages are read-only here (27 Nov 2026).** The site serves every `legal` document and the
/legal index (`page-legal` and its translations) from `apps/academorix/docs/src/internal/policies/legal/v1.0.2` in the repo, never from the
dataset (`apps/academorix/landing/src/constants/marketing/content/legal-pin.constant.ts`). The Studio keeps them visible but read-only:
no edit, create, publish, unpublish, discard, duplicate or delete, and a "Read-only: from repo" badge
(`src/constants/schema-types/documents/repo-pinned.constant.ts`). A legal change is a new `apps/academorix/docs/src/internal/policies/legal/vX` approved by the
owner; `scripts/republish-legal-from-repo.ts` (the owner runs it, dry-run first) brings the dataset's
copies back in line with the repo: the terms, privacy policy, DPA, cookie policy, delete-account page
and the /legal index in English, Arabic and Russian, built exactly as the site serves them
(`scripts/legal-republish.ts`, tested offline by `scripts/__tests__/legal-republish.test.ts`). The dry run prints
every field that differs; the write publishes the changed documents in one transaction.

```bash
cd apps/academorix/cms && npx sanity exec scripts/republish-legal-from-repo.ts --with-user-token -- --dry-run
cd apps/academorix/cms && npx sanity exec scripts/republish-legal-from-repo.ts --with-user-token
```

## Commands

```bash
pnpm --filter @academorix/cms dev        # Studio on :3333 (landing dev must run on :3100 for Presentation)
pnpm --filter @academorix/cms typecheck
pnpm --filter @academorix/cms build      # static Studio in dist/
pnpm --filter @academorix/cms typegen    # schema.json → apps/academorix/landing/src/types/sanity/sanity.types.type.ts
pnpm --filter @academorix/cms seed       # writes seed/landing*.ndjson (never touches the dataset)
pnpm --filter @academorix/cms seed:diff --export export.tar.gz  # dry run: what the import would change (never touches the dataset)
pnpm --filter @academorix/cms test       # seed checks only: schema, validation rules, Arabic completeness, translation integrity, round-trip, all languages
```

`sanity dev` runs React in strict mode (v6), so effects run twice in development. The Studio
has no custom React components today; any added later must clean up its effects.

`typegen` reads the GROQ in `apps/academorix/landing/src/functions/sanity/**` and writes the result types to `apps/academorix/landing/src/types/sanity/`.
Re-run it after changing a schema or a query, and commit `sanity.types.ts`. Query result types
are named `<QUERY_NAME>_RESULT` (e.g. `DOC_BY_SLUG_QUERY_RESULT`) since TypeGen v5, and inline
object shapes are hoisted into their own named types.

## Content lives in Sanity; the repo keeps a fallback snapshot

Every word the landing renders — pages, sports, solutions, resources, legal, navigation and the
site-wide copy in `siteSettings` (footer, contact, social links, chrome labels, notices, consent
banner, 404 page, SEO defaults, form labels and messages, component labels) — is authored here.
`apps/academorix/landing/src/constants/marketing/content/{local.ts,docs/*,navigation.ts,ar/*}` is a **build-time
fallback snapshot only**: the loader serves it when Sanity is unreachable, disabled or has no
document yet (logging `[content] fallback` in production), and `pnpm seed` turns it into NDJSON.
Editing the snapshot does not change the live site. A test
(`apps/academorix/landing/scripts/__tests__/content-boundary.test.mjs`, run by `pnpm --filter @academorix/landing test`) fails
if anything outside `lib/marketing/content/` imports it.

`siteSettings` strings may carry `{tokens}` (`From {price} / month`); each field's description in
the Studio names them. Keep every token when editing or translating.

## Seeding the dataset (a human runs this)

`pnpm seed` writes the files below (never touches the dataset; they are git-ignored) and fails on any
schema, validation, translation-integrity or round-trip problem; `pnpm test` runs the same checks
without writing:

| File                                  | Contents                                                                                                                                             | Import with |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- |
| `seed/landing.ndjson`                 | every English page-builder document + `navigation-en` + `siteSettings-en` (115)                                                                      | `--missing` |
| `seed/landing-en-replace.ndjson`      | English documents changed since the first import (`REPLACE_EN`: site settings, home, `/ai`, `/resources`, navigation, the seven resource hubs, …)    | `--replace` |
| `seed/landing-ar-full.ndjson`         | Arabic draft of every English document (115) + their EN ↔ AR `translation.metadata` (v6 shape)                                                      | `--replace` |
| `seed/landing-<L>-full.ndjson`        | one file per other language, `L` in `ru hi ur bn ml fil fa zh-hans fr es pt-br de tr`: the translated draft of every English document (115 each): `<enId>-<L>`, `navigation-<L>`, `siteSettings-<L>`, `language: "<L>"`. No metadata. | `--missing` |
| `seed/landing-translation-metadata.ndjson` | ONE `translation.metadata` per page-builder document (113), `translation-metadata-<enId>`, linking EN and all fourteen languages. Same ids as the EN ↔ AR ones in the Arabic file, which it replaces. | `--replace`, **last** |
| `seed/library.ndjson`                 | the resource library, EN + AR (posts, guides, templates, webinars, help articles, changelog: 56) + 28 `translation.metadata`                         | `--missing` |
| `seed/case-studies-drafts.ndjson`     | 3 **illustrative** case studies as unpublished drafts (`drafts.caseStudy-…`, `status: draft`, `illustrative: true`). Never publish them as they are. | `--missing` |
| `seed/change-*.ndjson`                | small change sets (`CHANGE_SETS`): named English documents + their Arabic twins + EN ↔ AR metadata, to ship one change alone                        | `--replace` |

**Dry run before the import (ACA-2546).** `pnpm seed:diff --export <file>` compares the seed files with
a copy of the live dataset (`sanity dataset export production export.tar.gz`, or its `data.ndjson`) and
prints, per seed document, `create`, `replace`, `same` or `keep`. A document whose published copy or
draft was edited after the cut-off (`--cutoff`, default 25 Oct 2026) is always `keep`: the seed never
overwrites an editor's change; the fields that differ are listed for a person to merge in the Studio.
`--plan <dir>` writes `plan-create.ndjson` (`--missing`), `plan-replace.ndjson` (`--replace`) and
`plan-keep.txt`. The import itself is run by Lukas or the CTO with a write token, never by an agent.

`pnpm seed:help` writes `seed/help.ndjson` (import with `--missing`): the in-app help library —
18 console nav sections + 3 persona apps as `helpCategory`, 81 console page topics + 14 mobile
persona-tab topics as `helpTopic`, each in EN / AR / RU (not the fifteen: built from the console
i18n locales), built from the console page-help and tab story copy in `packages/figentra/i18n/assets/lang`.
After the import editors own them in the Studio.

**How the per-language files are built.** One pipeline for every language: each English document is
run through the language's dictionary (`translate.ts`), so the draft equals what the landing renders
without a dataset copy. Arabic (`content/ar`) and Russian (`content/ru`) use their TypeScript
dictionaries; the twelve others read `apps/academorix/landing/public/i18n/<code>.json` (`{ strings: { English:
translation }, marks: {} }`, built by `apps/academorix/landing/scripts/land-i18n-assemble.mjs`) with `fs`, so
re-run `pnpm seed` after the dictionaries change. Only the Arabic set must be complete (a prose string
with no Arabic fails the seed). Russian and the twelve are **Beta and partial by design**: a string
with no translation stays English, and the seed prints the coverage per language instead of failing.
For every language a translated string must keep the English one's `{placeholders}`, `{{price:…}}`
tokens, tags, links and numbers (`skipReason`, the assembler's rule): a break in one of the twelve fails
the seed; in Arabic / Russian (hand-written) it is reported as a warning. Studio validation errors in a
Beta language (an SEO title over 70, a dropped `titleMark`) are warnings, not blockers. Pending flags
follow the landing: legal documents are `translationPending` + `noIndex` in every language (English
prevails); Arabic and Russian are also pending when a string is missing; the twelve carry no notice
(Beta). Library documents are not translated into the twelve (the site shows them in English).

**Translation links.** A page's `translation.metadata` lists every language that has a twin. Because a
document can have only one metadata document, the Arabic file keeps its own EN ↔ AR copy (it stays
valid on its own) and `landing-translation-metadata.ndjson` carries the same `_id`s with all fifteen
languages: import it **last** and with `--replace`, after every language file, or the links point at
documents that do not exist yet (Sanity may refuse the import). After a later import of
`landing-ar-full.ndjson` or a `change-*.ndjson` file, import the metadata file again.

```bash
cd apps/academorix/cms
npx sanity login                                                          # once, in a browser
pnpm seed
npx sanity dataset export production production-backup.tar.gz --overwrite  # backup first
npx sanity migration run translation-metadata-language-field --no-dry-run  # once (v6 upgrade)
npx sanity dataset import seed/landing.ndjson production --missing
npx sanity dataset import seed/landing-en-replace.ndjson production --replace
npx sanity dataset import seed/landing-ar-full.ndjson production --replace
# Every other language: --missing, so edits made in the Studio are never overwritten
for L in ru hi ur bn ml fil fa zh-hans fr es pt-br de tr; do
  npx sanity dataset import seed/landing-$L-full.ndjson production --missing
done
npx sanity dataset import seed/landing-translation-metadata.ndjson production --replace   # LAST
npx sanity dataset import seed/library.ndjson production --missing
npx sanity dataset import seed/case-studies-drafts.ndjson production --missing
# System status moved to https://status.academorix.com — remove the old hub:
npx sanity documents delete resource-status resource-status-ar translation-metadata-resource-status
```

**Import order: `change-legal-v1` before `change-founding-v1`.** Both change sets replace
`page-pricing` (and its fourteen twins): `change-legal-v1.ndjson` (ACA-2108) for the company's name
and the hosting wording, `change-founding-v1.ndjson` (ACA-2135) for the founding offer, each built
from its own branch. Import **`change-legal-v1.ndjson` first, then `change-founding-v1.ndjson`**, so
the founding copy is the one left standing; or, once ACA-2108 has landed, regenerate
`change-founding-v1.ndjson` with `pnpm seed` on top of it, which carries both changes. Importing
them the other way round puts the pre-founding pricing page back. Import the metadata file again
afterwards, as above.

To refresh one new language later and keep it in step with English, replace only the documents that
changed (the seed does not do it for you); `--missing` never touches an existing document.

Until `/ai`'s new content is imported, the landing serves the local `/ai` page instead of the
dataset's old one (the loader detects the old engine-diagram shape), so deploying code before
content never breaks the page.

Ids are deterministic (`page-home`, `page-home-ar`, `page-home-zh-hans`, `sport-football-ar`, `navigation-ar`,
`translation-metadata-page-home`…), so re-running an import updates in place. `--missing` only
creates documents that do not exist yet; `--replace` overwrites them (and **discards edits made
in the Studio** to those documents).

`seed` runs under `jiti`, not `sanity exec`: since v6 `sanity exec` loads scripts through Vite's
SSR module runner, which rejects named imports from CommonJS packages (`rrule`, via
`@academorix/domain`). `typegen` still uses `sanity exec`.

### Migration: translation links (v6 upgrade, a human runs this once)

`@sanity/document-internationalization` 6 stores `translation.metadata` links through
`sanity-plugin-internationalized-array` 5, which reads the language from a `language` field
instead of `_key`. The 4 metadata documents already in `production` are in the old shape; the
migration fixes them in place (the Arabic import then replaces them with the same v6 shape).

```bash
npx sanity migration run translation-metadata-language-field           # dry run: 8 patches on 4 docs
npx sanity migration run translation-metadata-language-field --no-dry-run
```

Until a type has at least one document in the dataset, the landing serves its local snapshot
for that type, so the site never breaks mid-migration.

## Deploying the Studio (a human)

```bash
cd apps/academorix/cms
npx sanity login
npx sanity deploy            # asks for a hostname the first time, e.g. academorix-web.sanity.studio
```

Then add the deployed Studio URL and the production landing URL as CORS origins
(`npx sanity cors add https://… --credentials`) and set `SANITY_STUDIO_PREVIEW_ORIGIN` to the
production landing URL when building the Studio for production.

## Secrets

Names only — values are created in sanity.io/manage → API and set by a human on the landing's
deployment (Worker secrets). Never in a file, test, log or chat.

| Name                       | Where             | Purpose                                                      |
| -------------------------- | ----------------- | ------------------------------------------------------------ |
| `SANITY_API_READ_TOKEN`    | landing           | Viewer token: draft mode + visual editing. Unset ⇒ both off. |
| `SANITY_REVALIDATE_SECRET` | landing + webhook | Signs the GROQ webhook to `/api/revalidate`. Unset ⇒ 503.    |

### Revalidation webhook (a human creates it)

sanity.io/manage → API → Webhooks → Create:

- URL: `https://<landing>/api/revalidate`, method POST, dataset `production`
- Trigger on: create, update, delete
- Filter: `_type in ["page", "sport", "solution", "resource", "legal", "navigation", "siteSettings", "post", "caseStudy", "template", "webinar", "changelogEntry", "helpArticle"]`
- Projection: `{_type, "slug": slug.current}`
- Secret: the value of `SANITY_REVALIDATE_SECRET`

## Known limits

- `sanity schema extract` / `sanity schema validate` resolve the whole workspace and call the API
  for the current user first, so they need network access to `api.sanity.io`; `pnpm typegen`
  uses `scripts/extract-schema.ts` instead and works offline.
- Versions move together: `sanity` / `@sanity/vision` / `@sanity/schema` 6.16,
  `@sanity/document-internationalization` 6.2 + `sanity-plugin-internationalized-array` 5.3 +
  `@sanity/language-filter` 5.0 (its required peer; pnpm otherwise resolves a v4-only 4.1), and
  `next-sanity` 13.3 in the landing (peers `sanity ^5.29 || ^6`).
- `sanity build` with auto-updates builds only our code (the Studio runtime is served from
  Sanity's CDN). The Studio is deployed (academorix.sanity.studio) and `deployment.appId` is set in
  `sanity.cli.ts`, so `sanity deploy` updates that same app.
