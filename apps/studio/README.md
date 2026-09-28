# @academorix/studio

Sanity Studio **v6** (`sanity` 6.16) for the Academorix landing site (`apps/web`). Standalone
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
sanity.config.ts        structure + presentation + document i18n (EN/AR) + vision
sanity.cli.ts           api, deployment, typegen config
env.ts                  project id, dataset, languages, preview origin
structure.ts            desk: Pages · Sports · Solutions · Resources · Legal (per language) · Settings (singletons)
presentation/resolve.ts document → landing URL (mirrors pathOf() in the landing)
schemaTypes/
  documents/            page, sport, solution, resource, legal, navigation, siteSettings (+ nav menu / featured rails)
  sections/             every page-builder section (core, home, sports, safety, ai, solutions, pricing)
  objects/              seo, accessibleImage (hotspot + alt), linkRef, ctaLink, priceTable, cells, navItem…
  helpers.ts, lists.ts  field builders; option lists mirroring the TS literal unions
scripts/seed.ts         TS content → seed/landing.ndjson (for `sanity dataset import`)
scripts/extract-schema.ts  offline schema.json for typegen
```

The schemas mirror the landing's TS content model (`apps/web/lib/marketing/content/schema/*.ts`)
field for field. Where Sanity cannot store a TS shape directly, a small value object stands in and
`apps/web/lib/sanity/normalize.ts` converts it back:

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

Document-level EN/AR via `@sanity/document-internationalization`: every document has a hidden
`language` field; the Translations menu creates the Arabic version. Slugs are unique per type
**and** language. `navigation` and `siteSettings` are singletons with one fixed id per language
(`navigation-en`, `navigation-ar`), pinned under **Settings**. The landing serves Arabic at `/ar`:
an AR document when one exists, else the English one with a "translation pending" notice. The
`translationPending` switch on a document shows that notice on a partial translation.

## Commands

```bash
pnpm --filter @academorix/studio dev        # Studio on :3333 (landing dev must run on :3100 for Presentation)
pnpm --filter @academorix/studio typecheck
pnpm --filter @academorix/studio build      # static Studio in dist/
pnpm --filter @academorix/studio typegen    # schema.json → apps/web/lib/sanity/sanity.types.ts
pnpm --filter @academorix/studio seed       # writes seed/landing.ndjson + seed/landing-ar.ndjson (never touches the dataset)
```

`sanity dev` runs React in strict mode (v6), so effects run twice in development. The Studio
has no custom React components today; any added later must clean up its effects.

`typegen` reads the GROQ in `apps/web/lib/sanity/**` and writes the result types next to it.
Re-run it after changing a schema or a query, and commit `sanity.types.ts`. Query result types
are named `<QUERY_NAME>_RESULT` (e.g. `DOC_BY_SLUG_QUERY_RESULT`) since TypeGen v5, and inline
object shapes are hoisted into their own named types.

## Seeding the dataset (a human runs this once)

```bash
cd apps/studio
npx sanity login                                      # once, in a browser
pnpm seed                                             # → seed/landing.ndjson (44 documents)
npx sanity dataset import seed/landing.ndjson production --missing
npx sanity dataset import seed/landing-ar.ndjson production --missing   # AR stubs + translation links, after EN
```

Ids are deterministic (`page-home`, `sport-football`, `navigation-en`…). To re-import after
editing the TS content: `--missing` only creates documents that do not exist yet;
`--replace` overwrites them (and **discards edits made in the Studio**).

`seed` runs under `jiti`, not `sanity exec`: since v6 `sanity exec` loads scripts through Vite's
SSR module runner, which rejects named imports from CommonJS packages (`rrule`, via
`@academorix/domain`). `typegen` still uses `sanity exec`.

### Migration: translation links (v6 upgrade, a human runs this once)

`@sanity/document-internationalization` 6 stores `translation.metadata` links through
`sanity-plugin-internationalized-array` 5, which reads the language from a `language` field
instead of `_key`. The 4 metadata documents already in `production` are in the old shape, so
the Studio's **Translations** menu does not see their EN↔AR links until this runs (the landing
does not read `translation.metadata`; the site is unaffected). New seeds already write `language`.

```bash
cd apps/studio
npx sanity dataset export production                                   # backup first
npx sanity migration run translation-metadata-language-field           # dry run: 8 patches on 4 docs
npx sanity migration run translation-metadata-language-field --no-dry-run
```

Until a type has at least one document in the dataset, the landing serves its local TS content
for that type, so the site never breaks mid-migration.

## Deploying the Studio (a human)

```bash
cd apps/studio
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
- Filter: `_type in ["page", "sport", "solution", "resource", "legal", "navigation", "siteSettings"]`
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
  Sanity's CDN). No `appId` is set yet, so a deployed Studio follows the `latest` channel;
  add `deployment.appId` after the first `sanity deploy` for version pinning.
