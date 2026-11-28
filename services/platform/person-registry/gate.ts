import { config } from "~encore/clients";

import { makeModuleGate } from "../../lib/module-gate";

/**
 * Person-registry's module gate (ACA-2583): every exposed endpoint (issue an Academorix ID, look
 * one up, send, list, decide and end link requests, the overview, a shared record and a member's
 * own IDs) refuses with `module_off` while `globalIds` is off for the caller's academy. It runs
 * after the registry's own `gate()` (`person_registry_blocked` while the registry is not enabled)
 * and the session; the generated endpoints call it first in their handler (`meta.module` needs a
 * `meta.risk` they do not declare). Named `moduleGate`: `gate` is the registry's own check.
 */
export const moduleGate = makeModuleGate((kind, key, authData) =>
  kind === "module"
    ? config.moduleFlag({ key }, authData ? { authData } : undefined)
    : config.capabilityFlag({ key }),
);
