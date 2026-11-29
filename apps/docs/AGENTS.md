# apps/docs — agent guide

The public Help Centre (`@academorix/docs`) at help.academorix.com: Fumadocs and MDX on Next.js, prerendered and
served by a Cloudflare Worker through OpenNext. Articles are in `content/docs/<product>/<section>/<page>.mdx`.
See `README.md`.

The root `AGENTS.md` rules apply here; for the look, `docs/standards/ui.md`.

- Write for the current product only: check the code, the i18n catalogs and the specs before stating anything.
- Write to `docs/standards/docs.md` (the style guide). `pnpm docs:lint` checks sentence length, banned, internal,
  sport and sample words, bold labels against that language's catalogue, shot ids and the frontmatter; it runs in
  this unit's `lint`. A new page has no baseline entry; `lib/style-lint.baseline.json` only comes down.
- `pnpm docs:check` (nightly in `tools/scripts/full-checks.sh`) lists each article the code no longer backs: a gone
  source, module, permission, label, app place, shot route or in-app help target. Fix the page (and its `updated`
  day) or the code; on the build box each drifted page becomes one ledger "new issue" line, never a Linear write.
- Every article carries the twelve frontmatter v2 fields (`docs/standards/docs-frontmatter.md`; `next build` fails
  without them). `status` and `permission` name a flags.ts module and an iam key: the badge and the "Needs:" line
  are worked out from them (`lib/products.ts`, `lib/page-facts.ts`), never typed on the page. After a flags.ts or
  permission change, run `pnpm --filter @academorix/docs facts:gen`.
- Care, Pay and Shop pages stay `review: pending` until a person has read them; `build:cf` refuses to publish
  while one is pending (`scripts/check-publish.mjs`). Never set `review: done` yourself.
- Every article is listed in its folder's `meta.json`; a translation is a sibling file and `TRANSLATIONS.md`
  says which exist (the tests check both).
- Never move or rename an article without a row in `lib/url-map.mjs` (its old address then redirects;
  `scripts/redirects.test.mjs` checks every one).
- These articles feed the assistant's help corpus: after a change, regenerate it
  (`pnpm --filter @academorix/backend help-corpus:gen`) and commit it. `assistant: false` keeps a mostly
  special-category article out of the corpus.
- The Worker entry drops the visitor's Cookie and Authorization and every Set-Cookie
  (`custom-worker.mjs`, `lib/edge.mjs`); keep it that way.

## PII

| Data | Where | Notes |
| --- | --- | --- |
| None: this unit stores and sends no personal data | static pages and a static search index searched in the browser | no analytics, no cookies (the console's session cookie is dropped at the edge, `lib/edge.mjs`); theme and language choices stay in the browser; `figentra.yaml` declares `pii: none` |
