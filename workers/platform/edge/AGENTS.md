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

## PII

| Data | Where | Notes |
| --- | --- | --- |
| None: requests pass through unchanged | nothing is stored, cached or logged by this Worker | the request URL, cookies and bodies reach only the app's own Worker; `src/__tests__/edge.test.ts` pins that logging is off |
