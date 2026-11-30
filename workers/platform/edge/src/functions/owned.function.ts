// The route patterns the edge Worker OWNS on the zone, per environment (ACA-2088). Each entry must
// be a `pattern` of ROUTES in src/functions/table.function.ts.
//
// Moving one host = adding its pattern here (one line, one change, one deploy). Rolling it back =
// taking the line out: the next edge deploy hands the route back to its `fallback`
// (packages/academorix/cli/src/core/scripts/deploy/cf-edge-routes.script.mjs). Production order and the 24 h rule: apps/academorix/docs/src/internal/runbooks/edge.md.
//
// Production starts EMPTY: no production host is served through the edge until the owner's word
// on the first move (help).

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
  ],
  production: [],
};
