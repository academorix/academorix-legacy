import { config } from "~encore/clients";

import { makeModuleGate } from "../../../../../../lib/module-gate";

/**
 * Video analysis' module gate (ACA-2583): trial-day video belongs to the `trials` module and
 * refuses with `module_off` while it is off for the academy (before the capability checks).
 */
export const gate = makeModuleGate((kind, key, authData) =>
  kind === "module"
    ? config.moduleFlag({ key }, authData ? { authData } : undefined)
    : config.capabilityFlag({ key }),
);
