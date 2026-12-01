# @academorix/edge

The edge Worker (ACA-2088): one Cloudflare Worker in front of every app host on academorix.com. It resolves each
request's host with the table in `src/functions/table.function.ts` and hands the request, unchanged, to the app's Worker
through a service binding (console, docs, ops, web, sites, oversight, pitch). Reserved and unknown hosts answer 404
from the edge itself. Nothing is read, logged or stored here. Runbook: [`apps/academorix/docs/src/internal/runbooks/edge.md`](../../../apps/academorix/docs/src/internal/runbooks/edge.md).

```text
src/main.ts                    the Worker: resolve the host, forward to the binding
src/functions/table.function.ts          the host tables (production, staging) and the bindings
src/functions/owned.function.ts          the zone routes the edge owns (applied after each deploy, not by wrangler)
src/functions/detach.function.ts         hosts the edge owns that an app Worker still serves as a Custom Domain
src/__tests__/edge.test.ts      node --test: the tables, the pass-through, logging off
wrangler.jsonc  runway.yaml     the Worker and its deploy description
```

```bash
pnpm --filter @academorix/edge test        # node --test src/__tests__/*.test.ts
pnpm --filter @academorix/edge typecheck
```

CI deploys it (`.github/workflows/frontends.yml`, job `edge`): staging on push to main, production after the
owner's approval. Routes are applied from `src/functions/owned.function.ts` by `pnpm academorix deploy cf-edge-routes <env>`; see the runbook.
