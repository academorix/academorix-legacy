// The route patterns the edge Worker OWNS on the zone, per environment (ACA-2088). Each entry must
// be a `pattern` of ROUTES in src/table.ts.
//
// Moving one host = adding its pattern here (one line, one change, one deploy). Rolling it back =
// taking the line out: the next edge deploy hands the route back to its `fallback`
// (tools/scripts/cf-edge-routes.mjs). Production order and the 24 h rule: docs/runbooks/edge.md.
//
// Production starts EMPTY: no production host is served through the edge until the owner's word
// on the first move (help). The routes declared for production are in apps/edge/wrangler.jsonc
// (`env.declared-production`, never deployed); this list is the subset that is ATTACHED, and
// src/edge.test.ts keeps both inside ROUTES. Never named here: a `retired`, `excluded` or other-zone
// route (src/table.ts).

import type { EdgeEnv } from "./table.ts";

export const OWNED: Readonly<Record<EdgeEnv, readonly string[]>> = {
  staging: [
    "staging.help.academorix.com/*",
    // ACA-2171: the single-level staging site hosts (Universal SSL covers them). The two-level
    // `*.sites-staging.academorix.com/*` is retired (no certificate) and never owned again.
    "*-sites-staging.academorix.com/*",
    "staging.ops.academorix.com/*",
    "staging.console.academorix.com/*",
    "staging.academorix.com/*",
    // The apps store and Oversight, staging only (ACA-2088 step 2): one label under the zone.
    "apps-staging.academorix.com/*",
    "oversight-staging.academorix.com/*",
  ],
  production: [],
};
