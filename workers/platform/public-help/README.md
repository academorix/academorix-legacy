# Public help Worker (`workers/platform/public-help`)

Signed-out answers on the landing and the Help Centre, from public pages only (ACA-2942 S4,
[ADR 0083](../../../docs/adr/0083-shared-assistant-widget-and-page-context.md) section 6 and the S4
addendum). Cloudflare AI Search retrieves from a corpus of public pages in R2; Claude writes the
answer through AI Gateway. It calls nothing on GCP, so it keeps answering while GCP is down.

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

```bash
pnpm --filter @academorix/public-help-worker corpus:build -- --out <empty folder>
```

Reads the landing's published pages and the Help Centre articles (the help-corpus generator's
sources and filters), keeps public pages only, puts legal and privacy pages in as a title and a
link, drops lines with an email, phone or prefixed id (the site's own contact lines) and refuses
any page that still carries one, and writes one Markdown object per page plus `manifest.json`. It
uploads nothing.

## The retrieval eval (picks the embedding model)

ADR 0083 A2: EmbeddingGemma (`@cf/google/embeddinggemma-300m`) against bge-m3 (`@cf/baai/bge-m3`)
on Workers AI, over the same corpus `corpus:build` writes. The query set (`eval/queries.ts`) is ten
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
model), embeds with both models, stops the Worker, prints a Markdown table to paste on ACA-2942
with the embedded counts for the cost line, and writes every query's top five to a JSON file. The
eval Worker is never deployed. `-- --check` checks the query set against the corpus offline;
`-- --fake` runs the whole pipeline with an offline stand-in embedder (no cloud call; its scores
say nothing about the models); `-- --endpoint <url>` uses an eval Worker already running.

The non-English wording of the queries is a draft for a native read; a changed query is a new run.

## Apply steps (CTO or owner; agents make no cloud write)

1. **Flag mirror**: create the KV namespaces (`wrangler kv namespace create academorix-public-help-flags`
   and `…-staging`), paste the ids into `wrangler.jsonc`; write `public-help/flags` as
   `{"ai.publicHelp":true,"ai.publicHelp.turnstile":false,"ai.widget.publicSearch":false,"ai.publicHelp.dailyCapCredits":200,"ai.publicHelp.monthlyCapCredits":6000}`.
   The config service's writer to this key is a follow-up.
2. **Corpus bucket**: create R2 buckets `academorix-public-help-corpus` (and `…-staging`); build the
   corpus into a fresh folder and upload it (for example `aws s3 sync <folder>
   s3://academorix-public-help-corpus --delete --exclude manifest.json --endpoint-url
   https://8c6048c0174bc3ae148c88792e7db5a9.r2.cloudflarestorage.com`).
3. **AI Search**: create instances `academorix-public-help` and `…-staging` over those buckets, with
   the embedding model the retrieval eval picks (above); no crawler source.
4. **AI Gateway**: create the gateway (authenticated; Anthropic key stored in the gateway, BYOK;
   request logs off; no Logpush job for it; rate limit on; cost analytics on), paste its id into
   `AI_GATEWAY_URL`.
5. **Secrets**: `wrangler secret put TURNSTILE_SECRET_KEY` (owner's Turnstile widget),
   `AI_GATEWAY_TOKEN`, `VISITOR_SALT` (random, 32+ bytes), for both environments.
6. **Turnstile widget** (owner): action `public-help`; paste its site key into `TURNSTILE_SITE_KEY`.
7. **Deploy** creates the Durable Object (migration `v1`) and the rate-limit namespaces 2101, 2102,
   2111, 2112.
8. **Billing notification** on the Academorix account backing the monthly cap.

## Check

```bash
pnpm --filter @academorix/public-help-worker typecheck
pnpm --filter @academorix/public-help-worker test
```

The tests use fakes only; they never call Cloudflare or Claude.
