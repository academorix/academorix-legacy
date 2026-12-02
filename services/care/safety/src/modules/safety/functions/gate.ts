import { config } from "~encore/clients";

import { makeModuleGate } from "../../../../../../platform/service-kit/module-gate";

/**
 * Safety's module gate (ACA-2630, CTO ruling D2 (a)): the pickup, incident, safeguarding, concern, credential, consent report, access log and emergency endpoints refuse with `module_off` while the module
 * is off for the academy (packages/academorix/api/src/core/flags.gates.ts names each endpoint's module).
 * Each of them is a `core` module: while config can't be read the gate answers the catalogue
 * default (on) and logs `module_flag_unreadable`, so a config outage never closes it.
 */
export const gate = makeModuleGate((kind, key, authData) =>
  kind === "module"
    ? config.moduleFlag({ key }, authData ? { authData } : undefined)
    : config.capabilityFlag({ key }),
);
