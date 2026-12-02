# Public help Worker (`workers/platform/public-help`)

Signed-out answers on the landing and the Help Centre, from public pages only (ACA-2942 S4,
[ADR 0083](../../../apps/academorix/docs/src/internal/adr/0083-shared-assistant-widget-and-page-context.md) section 6 and the S4
addendum). Cloudflare AI Search retrieves from a corpus of public pages in R2, embedded with
`@cf/baai/bge-m3` (the A2 outcome, below); Claude writes the answer through AI Gateway. It calls nothing on GCP, so it keeps answering while GCP is down.

**Flag-off.** It answers only when the flag mirror has `ai.publicHelp`, `ai.publicHelp.turnstile`
and `ai.widget.publicSearch` all on (CTO ruling R2). `ai.publicHelp.turnstile` is off everywhere
until Turnstile is live, so the effective state is off. Anything unreadable is off.

## Requests

Reached only through a service binding (no route, no workers.dev).

| Request | Answer |
| --- | --- |
| `GET /status` | `{ enabled }`, plus `turnstileSiteKey` while enabled |
| `POST /answer` `{ question, locale?, turnstileToken, context? }` | `{ answer, sources: [{ url, title }], local, code?, aiGenerated }` or `{ code }` with 400 / 403 / 404 / 429 / 503 |

`context` is `{ v: 1, app: "landing" \| "help", route }` and nothing else. Any other field (a user,
member, academy or tenant id, a record, a UI action) is refused.

## Before any answer, in order

1. the flags (above), read from Workers KV `public-help/flags`;
2. the body, strictly;
3. Turnstile siteverify with the secret and the token only (no `remoteip`);
4. the burst limits (5 a minute per visitor, 60 a minute for all) and the hourly counters (10 an
   hour per visitor, 600 for all), keyed on a salted daily hash of the address;
5. a health or safeguarding question gets a fixed line, no model call;
6. the daily and monthly credit caps (`ai.publicHelp.dailyCapCredits`,
   `ai.publicHelp.monthlyCapCredits`; 0 = no model call), reserving 3 credits before the call.

Then the question is scrubbed of emails, phone numbers and prefixed ids, AI Search retrieves five
chunks (no query rewrite, no generation), Claude answers through AI Gateway (logs off, cache at most
24 hours, no tools), and the reservation is settled with the answer's cost.

## The corpus

**English and Arabic only, by design (ADR 0083 A2 corpus rule, 1 Dec 2026).** The corpus indexes
only the source-of-truth pages: English (the source) and Arabic (the second launch language, with
a native reviewer). The other thirteen landing locales are machine translations awaiting native
reads, so they are never in the corpus and never quoted as fact; the eval measured exactly this
(thirteen locales retrieving the en and ar pages across languages, every bar passed with bge-m3).
Claude answers in the visitor's language from the en and ar passages. `CORPUS_LOCALES` in
`src/locales.ts` is the allow-list; a page in any other locale is refused as
`locale_not_in_corpus`, and retrieval drops a chunk from any other locale. A locale joins only
once it has a named native reader in the readiness config, with an eval re-run (ACA-2994).

**Source links in the visitor's language.** A retrieved en or ar page's link points to the
visitor's own locale when that page is published there, otherwise to the English one (the Arabic
one for an Arabic visitor): every landing page is served in all fifteen locales (the legal pages
in English and Arabic), and the Help Centre's articles per language are a generated static list
(`src/published-pages.ts`, from `pnpm --filter @academorix/public-help-worker published:pages`;
a test fails when it is stale). The list holds every published article, the ones the assistant
leaves out (`assistant: false`) included, and a link is titled in the language of the page it
points at: a Help Centre article by its own frontmatter title, a landing page by the landing's
dictionary (`apps/academorix/landing/public/i18n`; English where the dictionary has none). No
network call, and no word in the module is written by hand.

```bash
pnpm --filter @academorix/public-help-worker corpus:build -- --out <empty folder>
```

Reads the landing's published pages and the Help Centre articles (the help-corpus generator's
sources and filters), keeps English and Arabic public pages only, puts legal and privacy pages in as a title and a
link, drops lines with an email, phone or prefixed id (the site's own contact lines) and refuses
any page that still carries one, and writes one Markdown object per page plus `manifest.json`. It
uploads nothing.

## The retrieval eval (picks the embedding model)

**Outcome, 1 Dec 2026 (CTO; ADR 0083 A2): `@cf/baai/bge-m3`.** EmbeddingGemma 300m scored 0.940
and bge-m3 0.893 (both passed), but AI Search refuses `@cf/google/embeddinggemma-300m` for new
instances (deprecated, pointing to `@cf/google/embeddinggemma-2`). EmbeddingGemma 2 scored 0.813
plain (Urdu 0.70, under its bar) and 0.833 with its task prefixes (Urdu 0.70, French 0.60), so
bge-m3 is the only accepted model that passes every locale's bar. No Vectorize fallback is needed.

ADR 0083 A2: the candidates on Workers AI are EmbeddingGemma 300m
(`@cf/google/embeddinggemma-300m`), bge-m3 (`@cf/baai/bge-m3`) and EmbeddingGemma 2
(`@cf/google/embeddinggemma-2`, added to reproduce the CTO's run), over the same corpus
`corpus:build` writes. The query set (`eval/queries.ts`) is ten
visitor questions written in all fifteen languages (150 queries), each with the corpus keys that
answer it; a query is found when one of them is in the top five pages (recall@5). Bars: 0.8 for
Arabic, Urdu, Malayalam and Chinese, 0.7 for every other locale. The pick: among the models that
pass every bar, the higher mean recall@5; none passing means nothing is switched on.

**The one command** (CTO, from the repository folder, with `wrangler login` to the Academorix
account):

```bash
pnpm --filter @academorix/public-help-worker eval:retrieval
```

It starts the eval Worker (`eval/worker.ts`, `eval/wrangler.jsonc`) under `wrangler dev` (its AI
binding is remote, so the run is billed to the account: about 660 chunks and 150 queries per
model), embeds with each model, stops the Worker, prints a Markdown table to paste on ACA-2942
with the embedded counts for the cost line, and writes every query's top five to a JSON file. The
eval Worker is never deployed. `-- --check` checks the query set against the corpus offline;
`-- --fake` runs the whole pipeline with an offline stand-in embedder (no cloud call; its scores
say nothing about the models); `-- --endpoint <url>` uses an eval Worker already running;
`-- --models embeddinggemma-2 --prefixes` puts EmbeddingGemma's task prefixes
(`task: search result | query: ` and `title: none | text: `) before the queries and chunks (the
other models have none and run plain).

The non-English wording of the queries is a draft for a native read; a changed query is a new run.

### When the eval must run again (ACA-2994)

A real run records what it measured in `eval/last-eval.json`: the corpus manifest (pages and
chunks in total and per locale, a SHA-256 of every object's key and body, a SHA-256 of the query
set) and the scores. Commit that file with the run. The check builds the same manifest from the
corpus now and compares:

```bash
pnpm academorix check public-help-eval                  # from the repository root
pnpm --filter @academorix/public-help-worker eval:due   # the same
```

It fails, ending with the one command above (`eval:retrieval`), when a locale is added to or
removed from the corpus, the pages or the chunks move by more than 20%, one locale's pages move by
more than 30%, or the query set changed. Smaller content changes pass and are reported. The
thresholds are named constants in `eval/manifest.ts`. `-- --json` prints the current manifest;
`corpus:build` writes it too, as `evalManifest` in its `manifest.json`.

The 1 Dec 2026 run recorded no manifest, so the committed file is a baseline written from the
corpus when the check was added (`-- --write-baseline`, which refuses when a record exists), with
`eval: null` and the note "eval not yet recorded". The CTO's next run replaces it.

**What the corpus holds, and why en and ar only.** en: every published landing page (`LAND_DOCS`,
`noIndex` left out), the legal pages as a title and a link, and the Help Centre's English articles
the assistant keeps; ar: the Help Centre's Arabic articles the assistant keeps. The landing is read
in English only (`scripts/corpus-pages.ts`; its Arabic translation is a follow-up there), its
thirteen machine-translated locales stay out by design (A2 corpus rule, above), and the Help
Centre's Russian articles are refused as `locale_not_in_corpus`. Help Centre
articles with `assistant: false` stay out in every language (`assistantOptOuts`), which is why the
Help Centre contributes far fewer pages than it publishes.

## Apply steps (CTO or owner; agents make no cloud write)

Staging first, then production the same way.

1. **Flag mirror. Done 1 Dec 2026 (CTO).** KV namespaces `academorix-public-help-flags-staging`
   (`a44abeae17224c0f9dfe90b0b94c3786`) and `academorix-public-help-flags`
   (`8c4285e915a543b8b9483d0af3a5517b`), in `wrangler.jsonc`. Key `public-help/flags` holds the
   dark set (`publicSearch` false, `turnstile` false), in the shape
   `{"ai.publicHelp":true,"ai.publicHelp.turnstile":false,"ai.widget.publicSearch":false,"ai.publicHelp.dailyCapCredits":200,"ai.publicHelp.monthlyCapCredits":6000}`.
   The config service's writer to this key is a follow-up.
2. **Corpus buckets. Done 1 Dec 2026 (CTO).** R2 buckets `academorix-public-help-corpus-staging` and
   `academorix-public-help-corpus` (location hint weur), 156 public pages each (en 119, ar 37), keys
   `<locale>/<host><path>.md`. To refresh: build the corpus into a fresh folder and upload it (for
   example `aws s3 sync <folder> s3://academorix-public-help-corpus --delete --exclude
   manifest.json --endpoint-url https://8c6048c0174bc3ae148c88792e7db5a9.r2.cloudflarestorage.com`).
3. **AI Search (the owner's).** The API needs a service token for the R2 source, and token creation
   is the owner's, so the owner creates each instance in the dashboard (AI Search, Create, R2
   bucket), staging first:
   - instance `academorix-public-help-staging` on bucket `academorix-public-help-corpus-staging`,
     then `academorix-public-help` on `academorix-public-help-corpus`;
   - embedding model `@cf/baai/bge-m3`; chunk size 256 tokens, overlap 10%; vector index;
   - no AI Gateway on the instance; query rewrite off; reranking off; cache off; public endpoint
     off;
   - max results 5;
   - no crawler source.
4. **AI Gateways. Done 1 Dec 2026 (CTO).** `academorix-public-help-staging` and
   `academorix-public-help`, in `AI_GATEWAY_URL`, each set to:
   - authenticated, BYOK only (the Anthropic key is stored in the gateway);
   - request logs off, Logpush off, zero data retention on;
   - cache 24 hours;
   - rate limit 120 requests per 60 seconds, sliding.
5. **Keys** (owner): the Anthropic key into each gateway (BYOK) and the gateway auth tokens; then
   `wrangler secret put TURNSTILE_SECRET_KEY` (owner's Turnstile widget), `AI_GATEWAY_TOKEN`,
   `VISITOR_SALT` (random, 32+ bytes), for both environments.
6. **Turnstile widget** (owner): action `public-help`; paste its site key into
   `TURNSTILE_SITE_KEY` (the one placeholder left in `wrangler.jsonc`; `__tests__/config.test.ts`
   fails if any other comes back).
7. **Deploy** creates the Durable Object (migration `v1`) and the rate-limit namespaces 2101, 2102,
   2111, 2112. The Worker has no route and no workers.dev.
8. **Billing notification** on the Academorix account backing the monthly cap.

## Check

```bash
pnpm --filter @academorix/public-help-worker typecheck
pnpm --filter @academorix/public-help-worker test
```

The tests use fakes only; they never call Cloudflare or Claude.
