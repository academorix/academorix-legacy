import { config } from "~encore/clients";

import { makeModuleGate } from "../../../../../../lib/module-gate";

/**
 * Person-registry's module gate (ACA-2583): every exposed endpoint (issue an Academorix ID, look
 * one up, send, list, decide and end link requests, the overview, a shared record and a member's
 * own IDs) refuses with `module_off` while `globalIds` is off for the caller's academy. It runs
 * after the registry's own `registryGate()` (`person_registry_blocked` while the registry is not
 * enabled) and the session, before the input check, the permission, the row rule, the replay and
 * the transaction. The four generated endpoints declare `meta.module: "globalIds"`, so api.ts
 * writes the call; the hand-written ones (registry.ts, views.ts) make it themselves.
 */
export const gate = makeModuleGate((kind, key, authData) =>
  kind === "module"
    ? config.moduleFlag({ key }, authData ? { authData } : undefined)
    : config.capabilityFlag({ key }),
);
