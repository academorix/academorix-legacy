// The route patterns the edge Worker OWNS on the zone, per environment (ACA-2088). Each entry must
// be a `pattern` of ROUTES in src/functions/table.function.ts.
//
// Moving one host = adding its pattern here (one line, one change, one deploy). Rolling it back =
// taking the line out: the next edge deploy hands the route back to its `fallback`
// (packages/academorix/cli/src/core/scripts/deploy/cf-edge-routes.script.mjs). Production order and the 24 h rule: apps/academorix/help/src/internal/runbooks/edge.md.
//
// Production starts EMPTY: no production host is served through the edge until the owner's word
// on the first move (help). The routes declared for production are in workers/platform/edge/wrangler.jsonc
// (`env.declared-production`, never deployed); this list is the subset that is ATTACHED, and
// src/edge.test.ts keeps both inside ROUTES. Never named here: a `retired`, `excluded` or other-zone
// route (src/table.ts).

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
  production: [],
};
