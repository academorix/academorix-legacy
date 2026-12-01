# @academorix/public-help-worker

## 0.0.1

- ACA-2942 eval boot fix: the eval Worker booted under `wrangler dev` with "Incorrect type for map
  entry MAX_TEXTS", because its main module exported constants. `eval/worker.ts` now exports only
  its handler; the routes, limits and types move to `eval/handler.ts`. A test checks every
  wrangler config main module exports only handlers (and its Durable Object classes). The eval
  compatibility date is 2026-09-15, the newest the Mac wrangler dev (4.130) boots.
- ACA-2942 S4 a3 (ADR 0083 A2): the retrieval eval. A fixed query set (10 questions x 15 locales,
  expected corpus keys), recall@5 scoring against the addendum's bars (0.8 for ar, ur, ml, zh-Hans;
  0.7 for the rest), the pick rule, and an eval Worker run only under `wrangler dev`; one command
  (`eval:retrieval`) runs EmbeddingGemma and bge-m3. The corpus pages move into
  `scripts/corpus-pages.ts`, shared by `corpus:build` and the eval.
- ACA-2942 S4 (ADR 0083): the public help Worker, flag-off. Both-flags gate from the Workers KV
  mirror, Turnstile without `remoteip`, burst limits and Durable Object counters, credit caps,
  AI Search retrieval over the public corpus, Claude through AI Gateway (logs off), the corpus
  builder (public pages only, legal and privacy link-only, personal data refused).
