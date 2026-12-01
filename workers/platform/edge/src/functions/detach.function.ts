// Hosts the edge owns that an app Worker still ALSO serves as a Custom Domain (ACA-2177).
//
// One host, one owner: a host on the edge's owned list must not be a Custom Domain (or a second
// route) of any other Worker. Two attachments on one hostname work today only because a zone route
// wins over a Custom Domain on this zone (ACA-2032); if that precedence ever flipped, traffic would
// skip the edge, including the Ops Access check and the edge proof. `packages/academorix/cli/src/core/scripts/deploy/edge-domain-check.script.mjs`
// fails on every such host, except the ones listed here: staging hosts whose Custom Domain the owner
// has not detached yet (runbook apps/academorix/docs/src/internal/runbooks/edge.md, "One host, one owner").
//
// Taking a host off this list needs, in ONE change: the app's `custom_domain` entry out of its
// `wrangler.jsonc` and the host out of this list. The check also fails on a listed host that is no
// longer ambiguous, so the list cannot go stale. Production: a host is listed only for the 24-hour
// watch after its move (owned.ts); the detach that ends the watch takes it off again. Staging: the
// four hosts below, until the owner has done the runbook's staging steps.

import type { EdgeEnv } from "./table.function.ts";

export const DETACH_PENDING: Readonly<Record<EdgeEnv, readonly string[]>> = {
  staging: [
    "staging.academorix.com",
    "staging.console.academorix.com",
    "staging.help.academorix.com",
    "staging.ops.academorix.com",
  ],
  // ACA-2928, the maintenance move (owned.ts): the 24-hour watch. The detach (runbook "Production:
  // the cut-over plan", Change B) takes each host off again with its app's `custom_domain` entry.
  // go. has no Custom Domain (the console's catch-all serves it), so it is never ambiguous.
  production: ["auth.academorix.com", "console.academorix.com"],
};
