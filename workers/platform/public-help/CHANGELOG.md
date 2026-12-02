# @academorix/public-help-worker

## 0.0.1

- ACA-2994: a check says when the retrieval eval must run again. `eval:retrieval` now records what
  it measured in `eval/last-eval.json` (the corpus manifest: pages and chunks per locale, a content
  hash, the query set's hash; and the scores), and `eval:due` (`pnpm academorix check
  public-help-eval` from the root) builds the same manifest from the current corpus and fails with
  the one eval command when a locale is added or removed, the pages or chunks move by more than 20%,
  one locale's pages by more than 30%, or the query set changes. No run of 1 Dec recorded a
  manifest, so the committed file is a baseline from the corpus marked "eval not yet recorded"
  until the CTO's next run replaces it. `corpus:build` writes the same manifest into its
  `manifest.json`.
- ACA-2997: source links are titled in the language of the page they point at. `published:pages`
  now also writes each Help Centre article's title (from its own language file) and the landing
  pages' titles per language (from the landing's dictionaries), and `localizeSources` uses them,
  so a French link no longer carries an English title. The article list keeps the articles with
  `assistant: false` (they are on the site, so a visitor's own-language article is linked); the
  Russian articles are listed now that the Help Centre has them. The "no model passes" and "only
  model" pick reasons name a prefixed run as "<model> + prefixes". Stale paths after the
  structure move are fixed (the ts-resolve hook, the landing and assistant sources, the special
  terms and ids modules).
- ACA-2942 e4b (ADR 0083 A2 corpus rule, 1 Dec 2026): the corpus is English and Arabic only, by
  design. `CORPUS_LOCALES = ["en", "ar"]` (pinned by a test); a page in any other locale is
  refused as `locale_not_in_corpus`, and retrieval drops a chunk from any other locale. Source
  links point to the visitor's own locale when the page is published there, otherwise to the
  English one (the Arabic one for an Arabic visitor), from static lists: the landing's fifteen
  locales and a generated list of Help Centre articles per language (`published:pages`, checked
  by a test).
- ACA-2942 e4 (ADR 0083 A2 outcome, 1 Dec 2026): the embedding model is `@cf/baai/bge-m3`. AI
  Search refused the deprecated `@cf/google/embeddinggemma-300m`, and `@cf/google/embeddinggemma-2`
  missed the Urdu (and, with task prefixes, the French) bar. The eval adds `embeddinggemma-2` as a
  third candidate with an optional `--prefixes` run, so the CTO's numbers can be reproduced.
  `wrangler.jsonc` carries the CTO's flag KV namespace ids and AI Gateway names (the Turnstile site
  key stays the owner's placeholder); a config test keeps the Worker dark and guards the
  placeholders. The README apply steps mark the KV, R2 and gateway steps done and give the owner's
  AI Search settings.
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
