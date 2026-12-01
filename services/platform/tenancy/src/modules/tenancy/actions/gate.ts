import { config } from "~encore/clients";

import { makeModuleGate } from "../../../../../service-kit/module-gate";

/**
 * Tenancy's module gate (ACA-2630, CTO ruling D2 (a)): the structure, regions, seasons, sports, teams and staff endpoints refuse with `module_off` while the module
 * is off for the academy (packages/academorix/api/src/core/flags.gates.ts names each endpoint's module).
 * Each of them is a `core` module: while config can't be read the gate answers the catalogue
 * default (on) and logs `module_flag_unreadable`, so a config outage never closes it.
 */
export const gate = makeModuleGate((kind, key, authData) =>
  kind === "module"
    ? config.moduleFlag({ key }, authData ? { authData } : undefined)
    : config.capabilityFlag({ key }),
);
