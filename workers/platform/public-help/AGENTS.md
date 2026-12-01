# Public help Worker: agent guide

Read `README.md` and ADR 0083 section 6 with the S4 addendum first.

## Rules

1. **Both flags, fail closed.** No answer unless `ai.publicHelp`, `ai.publicHelp.turnstile` and
   `ai.widget.publicSearch` are all literally `true` in the mirror. A new path that answers must
   sit behind `publicAnswersOn` and have a test for each flag off.
2. **No personal data.** Read no `Authorization` header and no cookie; accept no user, member,
   academy or tenant id; never log the question. The only header read is `cf-connecting-ip`, and
   only to hash it with the daily salt. `__tests__/handler.test.ts` asserts this; keep it green.
3. **Turnstile without `remoteip`.** Siteverify gets the secret and the token only.
4. **Public pages only.** The corpus allow-list is `src/sources.ts`; legal and privacy pages are
   link-only; a page with an email, phone or prefixed id is refused.
5. **Nothing on GCP at request time.** Flags from KV, counters in the Durable Object.
6. **Tests use fakes.** Never call Cloudflare or Claude from a test.
7. **No cloud writes by agents.** Ids in `wrangler.jsonc` are placeholders the CTO fills.
8. **The retrieval eval runs on the CTO's login.** Agents run `eval:retrieval -- --check` or
   `-- --fake` only (no cloud call); the eval Worker (`eval/`) is never deployed.

## PII

| Data | Where | Notes |
| --- | --- | --- |
| The visitor's question (scrubbed) | Worker memory → AI Search → AI Gateway → Anthropic | not stored by us; gateway logs off, cache at most 24 hours |
| Rate-limit key (salted daily hash of the address) | rate-limit namespaces, Durable Object | the limit window only (at most an hour); never the address |
| Credit counters | Durable Object | numbers only, the counting period |
