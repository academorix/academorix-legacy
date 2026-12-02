# apps/academorix/docs — agent guide

The public Help Centre (`@academorix/docs`) at help.academorix.com: Fumadocs and MDX on Next.js, prerendered and
served by a Cloudflare Worker through OpenNext. Articles are in `content/docs/<product>/<section>/<page>.mdx`.
See `README.md`.

The root `AGENTS.md` rules apply here; for the look, `apps/academorix/docs/src/internal/standards/ui.md`.

Internal documents (runbooks, security, policies, DPIAs, specs, standards) live in `src/internal/` (index:
`src/internal/README.md`), the architecture decision records too (`src/internal/adr/`). Nothing in the site imports the
internal documents, `source.config.ts` builds only `src/content/docs/`, and `scripts/check-public-build.mjs` fails
`pnpm build` when one of them reaches the output. Never link a public article to one.

- Write for the current product only: check the code, the i18n catalogs and the specs before stating anything.
- Write to `src/internal/standards/docs.md` (the style guide). `pnpm academorix check docs-lint` checks sentence length, banned,
  internal, sport and sample words, bold labels against that language's catalogue, shot ids and the frontmatter; it
  runs in this unit's `lint`. A new page has no baseline entry; `src/functions/style-lint.baseline.json` only comes
  down.
- `pnpm academorix check docs-check` (nightly in `packages/academorix/cli/src/core/scripts/ci/full-checks.sh`) lists each article the
  code no longer backs: a gone source, module, permission, label, app place, shot route or in-app help target. Fix
  the page (and its `updated` day) or the code; on the build box each drifted page becomes one ledger "new issue"
  line, never a Linear write.
- Every article carries the twelve frontmatter v2 fields (`src/internal/standards/docs-frontmatter.md`; `next build`
  fails without them). `status` and `permission` name a flags.ts module and an iam key: the badge and the "Needs:"
  line are worked out from them (`src/functions/products.ts`, `src/functions/page-facts.ts`), never typed on the
  page. After a flags.ts or permission change, run `pnpm --filter @academorix/docs facts:gen`.
- Care, Pay and Shop pages stay `review: pending` until a person has read them; the production `build:cf`
  refuses a new or changed one while it is pending, staging shows it with the review-pending banner, and the
  pages live before 29 Nov are excused while unchanged (`src/functions/publish-gate.ts`,
  `src/functions/publish-excused.json`; CTO ruling 29 Nov). Never set `review: done` yourself.
- The look is the Help canvas v3 boards on Fumadocs' notebook layout (nav mode "top", tab mode "navbar"):
  every product folder is a `root: true` folder (one tab); the tab row, the More menu and Developers are
  placed by `src/functions/help-nav.ts`; a product shows only once it has pages, so Planner stays out of More.
  Status badges come from flags.ts through `src/functions/page-facts.ts` (no "Coming" badge; a module off by
  default says "Off until your academy asks"). Every section has its own pictogram
  (`src/functions/nav-icons.function.ts`, no repeats).
- Every article is listed in its folder's `meta.json`; a translation is a sibling file and `translations.md`
  says which exist (the tests check both).
- Never move or rename an article without a row in `lib/url-map.mjs` (its old address then redirects;
  `scripts/redirects.test.mjs` checks every one).
- These articles feed the assistant's help corpus: after a change, regenerate it
  (`pnpm --filter @academorix/backend help-corpus:gen`) and commit it. `assistant: false` keeps a mostly
  special-category article out of the corpus.
- A new article needs its place in `HELP_ARTICLE_PRIORITY`
  (`services/academorix/assistant/src/modules/help/functions/help-corpus-build.function.ts`; the backend test says so). The corpus has no
  size cut: every article goes in whole, and the assistant sends a question only the sections relevant
  to it (`help-retrieval.ts`, ACA-2879). A clear title and plain words in the first lines are what make
  an article found.
- `/openapi.json` (ACA-2743, `src/app/openapi.json/route.ts`) serves the public API's OpenAPI 3.1 document from
  `src/content/api/openapi.public.generated.json`, which `pnpm academorix gen openapi` writes at the repository root (from the
  endpoints marked `meta.public` and the guide `src/content/api/public-api-guide.md`). Both files are public, so they live
  outside `src/internal`; the route imports nothing from `src/internal` and the document names no path into it
  (`check-public-build` fails the build otherwise). Never edit the document here; `pnpm academorix gen openapi --check` fails when it is stale.
- The Worker entry drops the visitor's Cookie and Authorization and every Set-Cookie
  (`custom-worker.mjs`, `src/functions/edge.function.mjs`); keep it that way.
- The Help Centre Assistant (ACA-2732, `apps/academorix/docs/src/internal/standards/ui.md` "Help Centre Assistant") lives in the search dialog and
  shows only while the backend has `ai.publicHelp` and `ai.publicHelp.docs` on. The browser asks this site's
  `/api/assistant` (`app/api/assistant/route.ts`), which asks the backend at the Worker's `ACADEMORIX_API_URL` var
  with the question and language only. It answers from the same articles as the corpus above
  (`generated/docs-help-corpus.ts`, written by the same `help-corpus:gen`); `assistant: false` keeps an article out.

## PII

| Data | Where | Notes |
| --- | --- | --- |
| None: this unit stores and sends no personal data | static pages and a static search index searched in the browser | no analytics, no cookies (the console's session cookie is dropped at the edge, `src/functions/edge.function.mjs`); theme and language choices stay in the browser |
| A visitor's question to the Help Centre Assistant (ACA-2732), only while it is on | the open search dialog (memory) → `/api/assistant` → the backend (`services/academorix/assistant/src/modules/ai_consent/functions/docs-help.ts`) | nothing kept here or in the browser; the route forwards the question and language, and the visitor's address only with our Workers' edge proof (`EDGE_WORKER_SHARED_SECRET`, set by a human) for the backend's per-visitor limit; the dialog asks people not to type a child's name, contact details or health details, and the backend refuses a question with an email address or a phone number |
