# workers/platform/edge — agent guide

The edge Worker (ACA-2088): one Worker in front of every app host on academorix.com. It resolves the request's host
with `src/functions/table.function.ts` and hands the request, unchanged, to the app's Worker through a service binding.
Runbook: `apps/academorix/docs/src/internal/runbooks/edge.md`.

## Rules

1. **Nothing is read, logged or stored here.** The Worker passes the original URL, headers and body through;
   logging stays off (`observability` in `wrangler.jsonc`, pinned by `src/__tests__/edge.test.ts`) because sign-in
   links carry `?code=` and `?token=` in the URL.
2. **Routes are not in `wrangler.jsonc` on purpose.** Which zone routes the edge owns is `src/functions/owned.function.ts`,
   applied after each deploy by the `cf-edge-routes` script in the CLI.
3. **The host table is the only logic** (`src/functions/table.function.ts`): reserved and unknown hosts answer 404 from the
   edge itself; a new app host is a table row and a binding, with a test.
4. **No secret, no storage.** Bindings are names of other Workers on the account and must exist before the first
   deploy; the account id and the API origin are public configuration.
5. **Deploys go through CI** (`.github/workflows/frontends.yml`, job `edge`): staging on push to main,
   production by the owner's approval.

7. **The host lists are generated from `runway.yaml`** (ACA-3024, ADR 0084 section 9): each unit's `edge:` block declares its
   hosts, routes, fallbacks and ownership; `pnpm academorix gen edge` writes `/.generated/edge/`, and `gen edge --check`
   fails on a stale or hand-edited file. Until an environment is switched to the generated table the hand tables here stay,
   and `packages/academorix/cli/__tests__/deploy/edge-generated-parity.test.mjs` keeps both saying the same: change a host in
   the unit's `runway.yaml`, regenerate, and make the same change in `table.function.ts` / `owned.function.ts` in the same
   commit. Runbook: `apps/academorix/docs/src/internal/runbooks/edge.md`, "The generated edge table".

6. **The edge's own pages are generated, never written by hand** (ACA-3025). The words are the `edge.page.*` keys of
   `@academorix/i18n` (all fifteen languages; add a key to every catalogue, then run `pnpm --filter @academorix/edge gen:pages`),
   the look is the brand tokens (`tokens.css`: light and dark, the surface ladder, one lime action, system font fallbacks, no
   web-font fetch), the drawing is the brand illustration set. All of it is bundled at build time into
   `src/functions/edge-pages.generated.ts` (`scripts/gen-edge-pages.mjs`; `lint` runs it with `--check`); the Worker reads no
   database and fetches nothing at runtime. The language pick is one helper, `src/functions/language.function.ts`. No colour
   literal in a hand-written source (`src/__tests__/edge-pages.test.ts`). The sites Worker's cold-cache outage words
   (`apps/sites/sites/src/content/outage/words.json`) are generated from the same keys (`scripts/gen-outage-words.mjs`).

## PII

| Data | Where | Notes |
| --- | --- | --- |
| None: requests pass through unchanged | nothing is stored, cached or logged by this Worker | the request URL, cookies and bodies reach only the app's own Worker; `src/__tests__/edge.test.ts` pins that logging is off |
