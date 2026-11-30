# apps/academorix/docs — agent guide

The public Help Centre (`@academorix/docs`) at help.academorix.com: Fumadocs and MDX on Next.js, prerendered and
served by a Cloudflare Worker through OpenNext. Articles are in `content/docs/`. See `README.md`.

The root `AGENTS.md` rules apply here; for the look, `apps/academorix/docs/src/internal/standards/ui.md`.

Internal documents (runbooks, security, policies, DPIAs, specs, standards) live in `src/internal/` (index:
`src/internal/README.md`), the architecture decision records too (`src/internal/adr/`). Nothing in the site imports the
internal documents, `source.config.ts` builds only `src/content/docs/`, and `scripts/check-public-build.mjs` fails
`pnpm build` when one of them reaches the output. Never link a public article to one.

- Write for the current product only: check the code, the i18n catalogs and the specs before stating anything.
- Every article is listed in its folder's `meta.json`; a translation is a sibling file and `TRANSLATIONS.md`
  says which exist (the tests check both).
- These articles feed the assistant's help corpus: after a change, regenerate it
  (`pnpm --filter @academorix/backend help-corpus:gen`) and commit it. `assistant: false` keeps a mostly
  special-category article out of the corpus.
- The Worker entry drops the visitor's Cookie and Authorization and every Set-Cookie
  (`custom-worker.mjs`, `src/functions/edge.function.mjs`); keep it that way.

## PII

| Data | Where | Notes |
| --- | --- | --- |
| None: this unit stores and sends no personal data | static pages and a static search index searched in the browser | no analytics, no cookies (the console's session cookie is dropped at the edge, `src/functions/edge.function.mjs`); theme and language choices stay in the browser |
