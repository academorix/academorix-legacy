# @academorix/docs (the Help Centre)

The public Help Centre at **help.academorix.com** (staging: staging.help.academorix.com): guides for
owners, staff, coaches and families. [Fumadocs](https://fumadocs.dev) UI + MDX on Next.js 16,
prerendered at build and served by a Cloudflare Worker through OpenNext, like the landing
(`apps/academorix/landing`). Owner steps for domains and deploys: `apps/academorix/docs/src/internal/runbooks/help-centre.md`.

```bash
pnpm --filter @academorix/docs dev          # http://localhost:3250
pnpm --filter @academorix/docs build        # next build (static pages + the search index)
pnpm --filter @academorix/docs build:cf     # Worker entry check, then the OpenNext build
pnpm --filter @academorix/docs smoke:cf     # run that build under local workerd and fetch a few pages
pnpm --filter @academorix/docs test         # content, links, translations table, edge rules, corpus drift
```

## Content

- Articles are MDX in `content/docs/<section>/<article>.mdx`, with `title` and `description` in
  the frontmatter. Each folder's `meta.json` sets the section title and the order; every article
  must be listed there (`scripts/__tests__/content.test.mjs`).
- Write for the current product only: check the code, the i18n catalogs and the specs before
  stating anything, and never describe a feature that doesn't ship. Plain, short, sentence case
  (apps/academorix/docs/src/internal/standards/ui.md §6).
- Components: Fumadocs' defaults (`<Callout>`, `<Cards>`/`<Card>`, tables). No other markup.
- Links between articles are absolute paths without a language (`/getting-started/roles`);
  `src/components/mdx/mdx.tsx` sends each reader to the article in their language.
- `assistant: false` in an article's frontmatter keeps it out of the assistant's corpus (it stays on
  the site). Use it for an article that is mostly special-category (medical, safeguarding), which
  the assistant's checks would strip to fragments.

## Internal documents

`src/internal/` holds the repository's internal documents (runbooks, security, policies, DPIAs, specs, standards;
index: `src/internal/README.md`). They are never part of the site: `source.config.ts` builds only `src/content/docs/`, no
server bundle traces the folder, Tailwind and turbo do not read it, and `pnpm build` ends with
`scripts/check-public-build.mjs`, which fails when a sentence or path of one of them is in the output. The tests
(`__tests__/public-build.test.mjs`, `__tests__/public-pages.test.mjs`) check the search and that no page that is public
today is lost. The architecture decision records are internal documents too, in `src/internal/adr/`.

## Languages

`/en`, `/ar` (right to left) and `/ru`: one route tree `app/[lang]/…`, no middleware. Every URL
carries its language, English too, which is the shape the in-app Help panel links to
(`<helpCentreUrl>/<lang>/…`). The landing serves English unprefixed through a rewrite; here that
would break hydration (a prerendered page reached through a rewrite hydrates with another pathname,
and Fumadocs' sidebar and table of contents read it), so `/` and any path without a language
redirect to `/en` instead (`next.config.mjs`).

A translation is a sibling file, `<article>.ar.mdx` / `<article>.ru.mdx`. Without one, the page
still exists in that language and shows the English article with a notice, left to right, with a
canonical link to English, `noindex`, and outside the sitemap. `translations.md` lists what is
translated; the test checks it against the files. Section titles are in `meta.ar.json` /
`meta.ru.json`, the site's own words in `src/constants/copy.constant.ts`.

## One source with the assistant's help answers

The in-app assistant answers how-to questions from a help corpus
(`services/academorix/assistant/src/modules/assistant/generated/help-corpus.ts`). That corpus is built from two public
sources: the console's in-product help (`help.page.*` / `help.field.*` in the i18n catalogs, which
the Help panel shows) and **these MDX articles**. `services/scripts/help-articles.ts` reads them
in the Help Centre's order; `services/academorix/assistant/src/modules/help/functions/help-corpus-build.function.ts` turns each into a plain-text section with its
public URL, leaving out special-category lines exactly as it does for the catalogs. An Arabic or
Russian article joins its language's corpus only once it is translated.

After changing an article:

```bash
pnpm --filter @academorix/backend help-corpus:gen   # rewrite the corpus, then commit it
```

`pnpm --filter @academorix/docs test` and the backend's `help-corpus.test.ts` fail when it is stale.
Every article goes into the corpus whole, with no size cut. The assistant never sends the whole
corpus: for each how-to question it sends only the sections relevant to it, best first, within a
token budget (`services/academorix/assistant/src/modules/ai_consent/functions/help-retrieval.ts`, ACA-2879), so a growing Help Centre
pushes no article out.

## Look and feel

apps/academorix/docs/src/internal/standards/ui.md applies: Fumadocs UI is themed only with the brand's tokens
(`src/styles/globals.css` maps every `--color-fd-*` to `@academorix/brand/tokens.css` and
`@academorix/theming/theme.css`), light and dark, the brand fonts self-hosted from `@fontsource`
(Barlow, Barlow Condensed; Tajawal and Changa for Arabic; Roboto for Cyrillic), the brand wordmark
(`public/brand`, copied from `packages/academorix/brand/assets/logos`) and the brand illustration set
(`src/components/brand-illustration/brand-illustration.tsx`).

## Search, SEO, privacy

- **Search**: Fumadocs' built-in static search. `src/app/api/search/route.ts` writes one
  multilingual index at build; the browser downloads it and searches locally, filtered to the
  page's language (`src/components/search-dialog/search-dialog.tsx`, ⌘K). `/search` is the page the in-app Help panel
  opens.
- **SEO**: per-page title, description, canonical, hreflang and Open Graph (`src/functions/seo.function.ts`);
  `src/app/sitemap.ts` and `src/app/robots.ts`. Only a production build (`NEXT_PUBLIC_APP_ENV=production`)
  is indexable.
- **Privacy**: no analytics, no cookies. The Worker entry (`custom-worker.mjs`, checked by
  `scripts/check-worker-entry.mjs` before every `build:cf`) drops the visitor's Cookie and
  Authorization (the console's session cookie is `Domain=academorix.com`), removes any Set-Cookie,
  and sets CSP, HSTS and `X-Robots-Tag: noindex` outside production (`src/functions/edge.function.mjs`). Theme and
  language choices stay in the browser.
- **In-app links**: `/<lang>/articles/<id>` (the ids in `services/platform/support/src/modules/support/functions/help-articles.function.ts`)
  redirect to the matching article (`src/functions/article-ids.function.mjs`).

## Environment

| Variable | Kind | Purpose |
| --- | --- | --- |
| `NEXT_PUBLIC_SITE_URL` | public, build time | canonical origin for metadata and the sitemap (default `https://help.academorix.com`) |
| `NEXT_PUBLIC_APP_ENV` | public, build time | `production` makes pages indexable; anything else is `noindex` |
| `ACADEMORIX_APP_ENV` | Worker var (`wrangler.jsonc`) | `X-Robots-Tag: noindex` on every answer outside production |

No secrets.
