# @academorix/docs (the Help Centre)

The public Help Centre at **help.academorix.com** (staging: staging.help.academorix.com): guides for
owners, staff, coaches and families. [Fumadocs](https://fumadocs.dev) UI + MDX on Next.js 16,
prerendered at build and served by a Cloudflare Worker through OpenNext, like the landing
(`apps/web`). Owner steps for domains and deploys: `docs/runbooks/help-centre.md`.

```bash
pnpm --filter @academorix/docs dev          # http://localhost:3200
pnpm --filter @academorix/docs build        # next build (static pages + the search index)
pnpm --filter @academorix/docs build:cf     # publish gate, Worker entry check, then the OpenNext build
pnpm --filter @academorix/docs facts:gen    # status and permission facts from flags.ts and the iam catalogue
pnpm --filter @academorix/docs smoke:cf     # run that build under local workerd and fetch a few pages
pnpm --filter @academorix/docs test         # content, links, translations table, edge rules, corpus drift
```

## Content

- Articles are MDX in `content/docs/<product>/<section>/<page>.mdx` (docs plan section 5), served
  at `/<lang>/<product>/<section>/<page>`, with the twelve frontmatter v2 fields
  (`docs/standards/docs-frontmatter.md`, checked by `lib/frontmatter.ts`: `next build` fails on a
  missing one). The status badge and the "Needs:" permission are worked out from `status` and
  `permission` through `lib/product-facts.generated.json` (`pnpm --filter @academorix/docs
  facts:gen` after a flags.ts or permission change), never typed. Care, Pay and Shop pages publish
  only with `review: done`: `build:cf` runs `scripts/check-publish.mjs` first. Each
  folder's `meta.json` sets its title and order (the root lists the products, a product its
  sections, a section its pages); every article must be listed there (`scripts/content.test.mjs`).
  Slugs are English in every language, lowercase, hyphenated, four words at most.
- A slug never changes without a row in `lib/url-map.mjs`: `lib/redirects.mjs` turns each row into
  permanent redirects in every language, and `scripts/redirects.test.mjs` follows every old address.
  The articles moved to this scheme on 28 Nov 2026 (ACA-2682) by `scripts/move-to-product-urls.mjs`.
- Write for the current product only: check the code, the i18n catalogs and the specs before
  stating anything, and never describe a feature that doesn't ship. Plain, short, sentence case
  (docs/standards/ui.md §6).
- Components: Fumadocs' defaults (`<Callout>`, `<Cards>`/`<Card>`, tables). No other markup.
- Links between articles are absolute paths without a language (`/academorix/settings-and-roles/roles`);
  `components/mdx.tsx` sends each reader to the article in their language.
- `assistant: false` in an article's frontmatter keeps it out of the assistant's corpus (it stays on
  the site; every other article says `assistant: true`). Use it for an article that is mostly special-category (medical, safeguarding), which
  the assistant's checks would strip to fragments.

## Languages

`/en`, `/ar` (right to left) and `/ru`: one route tree `app/[lang]/…`, no middleware. Every URL
carries its language, English too, which is the shape the in-app Help panel links to
(`<helpCentreUrl>/<lang>/…`). The landing serves English unprefixed through a rewrite; here that
would break hydration (a prerendered page reached through a rewrite hydrates with another pathname,
and Fumadocs' sidebar and table of contents read it), so `/` and any path without a language
redirect to `/en` instead (`next.config.mjs`).

A translation is a sibling file, `<article>.ar.mdx` / `<article>.ru.mdx`. Without one, the page
still exists in that language and shows the English article with a notice, left to right, with a
canonical link to English, `noindex`, and outside the sitemap. `TRANSLATIONS.md` lists what is
translated; the test checks it against the files. Section titles are in `meta.ar.json` /
`meta.ru.json`, the site's own words in `lib/copy.ts`.

## One source with the assistant's help answers

The in-app assistant answers how-to questions from a help corpus
(`services/insights/assistant/generated/help-corpus.ts`). That corpus is built from two public
sources: the console's in-product help (`help.page.*` / `help.field.*` in the i18n catalogs, which
the Help panel shows) and **these MDX articles**. `services/scripts/help-articles.ts` reads them
in the Help Centre's order; `services/insights/assistant/help-corpus-build.ts` turns each into a plain-text section with its
public URL, leaving out special-category lines exactly as it does for the catalogs. An Arabic or
Russian article joins its language's corpus only once it is translated.

After changing an article:

```bash
pnpm --filter @academorix/backend help-corpus:gen   # rewrite the corpus, then commit it
```

`pnpm --filter @academorix/docs test` and the backend's `help-corpus.test.ts` fail when it is stale.
Every article goes into the corpus whole, with no size cut. The assistant never sends the whole
corpus: for each how-to question it sends only the sections relevant to it, best first, within a
token budget (`services/insights/assistant/help-retrieval.ts`, ACA-2879), so a growing Help Centre
pushes no article out.

## Look and feel

docs/standards/ui.md applies: Fumadocs UI is themed only with the brand's tokens
(`styles/globals.css` maps every `--color-fd-*` to `@academorix/brand/tokens.css` and
`@academorix/theming/theme.css`), light and dark, the brand fonts self-hosted from `@fontsource`
(Barlow, Barlow Condensed; Tajawal and Changa for Arabic; Roboto for Cyrillic), the brand wordmark
(`public/brand`, copied from `packages/academorix/brand/assets/logos`) and the brand illustration set
(`components/brand-illustration.tsx`).

The home's people (Help Centre style v2 "People", HelpV2Home) are the fictional cast from the design
repository (`imagery/CAST.md`), 256 px WebP in `public/people`: the staff official photos
(`_assets/mobile-staff-<name>.webp` as `staff-<name>.webp`: Khalid owner, Mariam admin, Dalia staff,
Noor front desk, Yusuf finance, Omar coach, Leila medical), the athlete's 3D head
(`_assets/mobile-char-layla-head-256.webp`) and the support person (`_assets/mobile-support-qossai.webp`,
with the verified mark). The parent tile keeps the brand guardian pictogram (CTO ruling 29 Nov: no
realistic guardian photo as a profile picture). The branded 404's role pills (HelpNotFound) show the
same faces at 32 px, from the one table in `lib/role-photos.ts`. The Operator role (Academorix's own
staff) shows the support person; the Authority, whose officials are not in the cast, shows the brand
report pictogram (`ROLE_PICTOGRAMS`). The Authority's role page takes Oversight's stage for its badge and
its search rule (`ROLE_PAGE_PRODUCTS` in `lib/products.ts`): "Beta, by invitation", `noindex`.

## Search, SEO, privacy

- **Search**: Fumadocs' built-in static search. `app/api/search/route.ts` writes one
  multilingual index at build; the browser downloads it and searches locally, filtered to the
  page's language (`components/search-dialog.tsx`, ⌘K). `/search` is the page the in-app Help panel
  opens.
- **SEO**: per-page title, description, canonical, hreflang and Open Graph (`lib/seo.ts`);
  `app/sitemap.ts` and `app/robots.ts`. Only a production build (`NEXT_PUBLIC_APP_ENV=production`)
  is indexable.
- **Privacy**: no analytics, no cookies. The Worker entry (`custom-worker.mjs`, checked by
  `scripts/check-worker-entry.mjs` before every `build:cf`) drops the visitor's Cookie and
  Authorization (the console's session cookie is `Domain=academorix.com`), removes any Set-Cookie,
  and sets CSP, HSTS and `X-Robots-Tag: noindex` outside production (`lib/edge.mjs`). Theme and
  language choices stay in the browser.
- **In-app links**: `/<lang>/articles/<id>` (the ids in `services/platform/support/help-articles.ts`)
  redirect to the matching article (`lib/article-ids.mjs`).

## Environment

| Variable | Kind | Purpose |
| --- | --- | --- |
| `NEXT_PUBLIC_SITE_URL` | public, build time | canonical origin for metadata and the sitemap (default `https://help.academorix.com`) |
| `NEXT_PUBLIC_APP_ENV` | public, build time | `production` makes pages indexable; anything else is `noindex` |
| `ACADEMORIX_APP_ENV` | Worker var (`wrangler.jsonc`) | `X-Robots-Tag: noindex` on every answer outside production |

No secrets.
