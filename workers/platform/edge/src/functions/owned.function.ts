// The route patterns the edge Worker OWNS on the zone, per environment (ACA-2088). Each entry must
// be a `pattern` of ROUTES in src/functions/table.function.ts.
//
// Moving one host = adding its pattern here (one line, one change, one deploy). Rolling it back =
// taking the line out: the next edge deploy hands the route back to its `fallback`
// (packages/academorix/cli/src/core/scripts/deploy/cf-edge-routes.script.mjs). Production order and the 24 h rule: apps/academorix/docs/src/internal/runbooks/edge.md.
//
// Production: the first move is console + ops (ACA-2928, CTO ruling 30 Nov): maintenance mode is
// answered by the edge, so the hosts it must switch go through the edge first, ahead of help and
// sites. PREPARED ONLY: this change is held until the owner's word, then deployed by `frontends`
// (env prod, target edge) with the owner's approval. The routes declared for production are in
// workers/platform/edge/wrangler.jsonc (`env.declared-production`, never deployed); this list is the subset that
// is ATTACHED, and src/edge.test.ts keeps both inside ROUTES. Never named here: a `retired`,
// `excluded` or other-zone route (src/table.ts).

import type { EdgeEnv } from "./table.function.ts";

export const OWNED: Readonly<Record<EdgeEnv, readonly string[]>> = {
  staging: [
    "staging.help.academorix.com/*",
    // ACA-2171: the single-level staging site hosts (Universal SSL covers them). The two-level
    // `*.sites-staging.academorix.com/*` is retired (no certificate) and never owned again.
    "*-sites-staging.academorix.com/*",
    "staging.ops.academorix.com/*",
    "staging.console.academorix.com/*",
    "staging.academorix.com/*",
    // The apps store, staging only (ACA-2088 step 2): one label under the zone.
    "apps-staging.academorix.com/*",
    // Not owned yet: "oversight-staging.academorix.com/*". Oversight's staging Worker is not in the
    // account (PENDING_WORKERS in src/table.ts), so the route is declared and catalogued but not
    // attached until it is deployed; add the line back in the same change as its binding.
  ],
  production: [
    // ACA-2928: the maintenance move. Both hosts still have their app's Custom Domain underneath for
    // the 24-hour watch (src/detach.ts DETACH_PENDING.production). auth., go. and the academy hosts
    // follow in their own change (runbook apps/academorix/docs/src/internal/runbooks/edge.md, "Maintenance move").
    "console.academorix.com/*",
    "ops.academorix.com/*",
  ],
};
