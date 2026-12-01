# apps/sites/renderer — agent guide

The academy websites (`@academorix/sites-renderer`): one multi-tenant Cloudflare Worker (Next.js through OpenNext) that renders
every academy's public site from the API's published `SiteDocument` (ADR-0021). Read `README.md` (hosts, search and
sharing, the embed widgets) and `apps/academorix/help/src/internal/standards/ui.md` first; the root `AGENTS.md` holds.

## Rules

1. **The request `Host` is the only input.** `GET /sites/resolve?host=` on the API answers the branding and the
   published document; every miss is a 404. A tenant id never comes from the page.
2. **Content is plain text in allow-listed sections.** The app never renders HTML from content.
3. **No cookie and no credential reaches the app.** The Worker drops `Cookie` and `Authorization` before the app
   runs and any `Set-Cookie` on the way out (`custom-worker.mjs`, `src/functions/edge-request.function.ts`); only
   `POST /api/revalidate` keeps `Authorization`. A test pins it (`scripts/__tests__/site-edge.test.mjs`).
4. **Only production is indexable.** Every other environment answers `noindex, nofollow`, a closed `robots.txt`
   and an empty sitemap (`src/functions/seo.function.ts`).
5. **Generated CSS is generated.** Edit `src/styles/v3`, then run `node scripts/build-css.mjs`; `--check` must
   say every sheet is current.
6. **Helpers are in `src/functions/`**, never a `lib/`, `utils/` or `helpers/` folder; tests sit in `__tests__/`
   beside their subject.
7. **The embed widgets** (`embed/`, `public/embed/`) set no cookie and use no storage of their own; a visitor's
   System / Light / Dark choice stays in `localStorage` only, never a cookie.
8. **Secrets:** none in the repo; the Worker's names are in `wrangler.jsonc`, values set by a human.

## PII

| Data | Where | Notes |
| --- | --- | --- |
| The academy's published website content (names of programmes, staff the academy chooses to show, news posts and their authors, gallery photos with consent) | the API's `SiteDocument`, rendered here, cached by the Worker | only what the academy published; no athlete data; photos only with the recorded consent (the website rows in the root `AGENTS.md` and `README.md`) |
| Visitor requests | not stored | cookies and authorisation headers are dropped; no analytics in the Worker |
