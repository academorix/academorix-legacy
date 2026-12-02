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
4. **Public pages only, English and Arabic only.** The corpus allow-list is `src/sources.ts`
   (hosts) and `CORPUS_LOCALES` in `src/locales.ts` (en, ar; ADR 0083 A2 corpus rule): the other
   thirteen locales are machine translations, never in the corpus. Adding a locale needs a named
   native reader and an eval re-run (ACA-2994). Legal and privacy pages are link-only; a page with
   an email, phone or prefixed id is refused. Source links go to the visitor's locale from static
   lists only (`src/published-pages.ts` is generated: run `published:pages` after a Help Centre
   article is added, retitled or removed, or a landing dictionary changes a page title). The link's
   title comes from the same module, in the language of the page the link points at.
5. **Nothing on GCP at request time.** Flags from KV, counters in the Durable Object.
6. **Tests use fakes.** Never call Cloudflare or Claude from a test.
7. **No cloud writes by agents.** The KV namespace ids and AI Gateway names in `wrangler.jsonc` are
   the ones the CTO created (1 Dec 2026); the Turnstile site key is the one placeholder left (the
   owner's). `__tests__/config.test.ts` keeps the Worker dark (no route, no workers.dev) and
   fails on any other placeholder.
8. **The retrieval eval runs on the CTO's login.** Agents run `eval:retrieval -- --check` or
   `-- --fake` only (no cloud call); the eval Worker (`eval/`) is never deployed. When
   `eval:due` (`pnpm academorix check public-help-eval`) fails, the eval is due: hand the command it
   prints to the CTO. Never edit `eval/last-eval.json` by hand, never write a baseline over a
   record, and never raise the thresholds in `eval/manifest.ts` to make the check pass (ACA-2994).
9. **The embedding model is `@cf/baai/bge-m3`** (ADR 0083 A2 outcome, 1 Dec 2026), set on the AI
   Search instances. Changing it means a new eval run and an ADR note, not a config edit.

## PII

| Data | Where | Notes |
| --- | --- | --- |
| The visitor's question (scrubbed) | Worker memory → AI Search → AI Gateway → Anthropic | not stored by us; gateway logs off, cache at most 24 hours |
| Rate-limit key (salted daily hash of the address) | rate-limit namespaces, Durable Object | the limit window only (at most an hour); never the address |
| Credit counters | Durable Object | numbers only, the counting period |
