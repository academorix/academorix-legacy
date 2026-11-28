import { config } from "~encore/clients";

import { makeModuleGate } from "../../lib/module-gate";

/**
 * Wearables' module gate (ACA-2583): connecting, confirming and disconnecting Footbar, an
 * athlete's link, sessions, team and event load, EPTS quotes, fetches and timelines, and the
 * Settings integration page refuse with `module_off` while `wearables` is off for the academy.
 * The generated endpoints call it first in their handler: `meta.module` needs a `meta.risk`,
 * which these endpoints (their rule is read inside the transaction) do not declare.
 *
 * Open on purpose: Footbar's own browser callback and webhook (the provider calls them; a
 * callback only completes an attempt the gated connect started, and the webhook is queued for the
 * internal worker). Internal endpoints stay ungated, as everywhere.
 */
export const gate = makeModuleGate((kind, key, authData) =>
  kind === "module"
    ? config.moduleFlag({ key }, authData ? { authData } : undefined)
    : config.capabilityFlag({ key }),
);
