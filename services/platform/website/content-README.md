# website content bridge

Ops > Website > Pages, Page detail, Structure, Redirects, Activity. The words stay in the content engine
(Sanity, project `8h1qe8ww`, dataset `production`); Ops is the door. Contract:
`packages/academorix/api/src/website-content.ts` (also: the redirects document the landing edge reads).
Files: `content-*.ts` (the pure rules are `content-rule.ts` and `content-structure.ts`).

## Content engine access

- `content-store.ts`: the one interface (`ContentStore`) and the in-memory `FakeContentStore`.
- `content-sanity.ts`: Sanity over HTTP, token = Encore secret `SanityOpsToken` (an **Editor** token, created and
  set by the owner; no value is ever in this repo), read only through `readAppSecret`.
- `content-source.ts`: provider-mode convention. Tests, `encore run` (local) and preview environments use the
  fake (`content-fixture.ts`: a hand-kept sample of the landing snapshot's documents, ids and addresses; not
  generated). Development, staging and production use Sanity; without the token the bridge answers
  `website_content_unavailable` (503), it never falls back to the fake there.
- Sanity facts it relies on: page documents are `page | sport | solution | resource | legal`, ids
  `<type>-<slug>` (`-ar`, `-ru` for translations), `language` on each, drafts are `drafts.<id>`; the navigation
  is the singleton `navigation-<language>` (`menus[]`, `productBar[]`, `footer`, `ctas`).

## Operator endpoints (auth: operator, second factor; read = any operator, write = capability `website`)

| Method + path | Purpose | Step-up | Reason |
| --- | --- | --- | --- |
| GET `/website/operator/content-overview` | Website overview: page counts, structure, redirects, fallbacks, recent | | |
| GET `/website/operator/pages` | list with languages and status; filters `q type language languageStatus status editedBy`, `limit`, `cursor` | | |
| GET `/website/operator/pages/:docType/:slug` | sections in order, history, what a publish would do | | |
| GET `.../pages/:docType/:slug/publish-preview?locales=` | summary of changes and the checks | | |
| POST `.../publish` | make the drafts live (`locales`, `reason`) | yes | optional |
| POST `.../restore` | a published version becomes a new draft (`locale`, `revision`, `reason`) | yes | required |
| POST `.../schedule`, `.../unschedule` | publish at a time (`at`); the cron publishes what is due | yes | optional |
| GET `/website/operator/redirects` | list with checks, 30-day hits, counts; filters `q filter` | | |
| GET `.../redirects/check?from&to&excludeId` | the live checks as you type | | |
| POST `.../redirects`, PUT/DELETE `.../redirects/:id` | add, edit, remove | yes | optional |
| POST `.../redirects/import-preview`, `.../redirects/import` | CSV `from,to[,type]` | import | optional |
| GET `/website/operator/structure`, `.../structure/check` | the site map, link check | | |
| PUT `.../structure` | save edits to a DRAFT of the navigation | | |
| POST `.../structure/publish` | publish the draft; refused while a link reaches nothing | yes | optional |
| POST `.../structure/discard` | drop the draft | | |
| GET `/website/operator/activity` | who changed or published what; filters `type actor result q since` | | |
| GET `/website/operator/fallbacks` | "served from fallback" report | | |

Public (no sign-in, rate limited): GET `/website/public/redirects` (the document the landing edge reads, cached
60 s), POST `/website/public/redirect-hit {from}`, POST `/website/public/fallback-report {kind, path, locale?}`.
The two POSTs are counted per path and day with no personal data and are not in the typed client.

## Rules

- Publish is refused (`website_content_blocked`) while a link in the draft reaches nothing (an internal link
  must be a published page, a redirect source or an app route: `APP_ROUTE_PREFIXES`), a required field is empty
  (title, seo title and description, a hero's title) or a price is typed into the words (a currency next to
  digits). "All three languages have the same sections" only informs. Nothing to publish = `website_content_state`.
- Redirects: a loop cannot be saved; a repeated `from` is refused; a chain or an unpublished target only warns
  (the check returns `suggestedTo`, the end of the chain).
- Structure: a link that reaches nothing blocks the publish; a page with no product bar, beside pages of its
  menu that have one, only warns.
- Audit: `website_changes` (subjects `page`, `structure`, `redirect`) and the operator trail: the address,
  languages, field names, version numbers and the typed reason. Never words. The Activity feed merges those
  with the content engine's own history; the Ops token's own writes are not repeated from the engine.

## PII

| Data | Table | Class | Notes |
| --- | --- | --- | --- |
| Redirects (paths, who added: operator user id) | `website_redirects` | public once served | the landing edge reads paths only |
| Fallback and redirect-use counts (kind, path, language, day) | `website_content_counts` | internal | no visitor id, IP or user agent |
| A scheduled publish (page, languages, time, operator user id) | `website_page_schedules` | internal | removed when it runs |
| Page words and the navigation | the content engine, not here | public once published | Ops reads and writes them through the Ops token; only ids and field names are kept in Ops |

## Owner steps

1. sanity.io/manage -> project `8h1qe8ww` -> API -> Tokens -> Add API token: name `Academorix Ops`, permission
   **Editor** (it publishes and writes drafts). Set it as the Encore secret `SanityOpsToken` for each deployed
   environment (dev, staging, production); local work and tests do not need it.
2. The operators who publish need `website` (Ops > Roster), as for the rest of the section.
3. Keep the Sanity webhook of the landing (`/api/revalidate`) on create, update and delete: a publish from Ops
   changes the dataset like a publish from the Studio, so the landing refreshes the same way.
4. The landing edge (another agent) reads `GET /website/public/redirects`, counts uses with `redirect-hit` and
   says it served a fallback with `fallback-report`. The 12 redirects of `apps/web/next.config.mjs` that do not
   use patterns are seeded (migration 4); the pattern ones (`case-studies/*`, `webinars/*`, `help/*`, host
   redirects, `/en` prefix) stay in `next.config.mjs`.
5. The dataset must hold the redesign's documents and `productBar` before the structure link check can pass
   (the landing still serves some pages from its snapshot until the seed is imported).
