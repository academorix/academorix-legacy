import { config } from "~encore/clients";

import { makeModuleGate } from "../../../../../../lib/module-gate";

/**
 * Facilities' module gate (ACA-2583): facility bookings refuse with `module_off` while the
 * `bookings` module is off for the academy. Opening hours, blocks, the family self-booking and hire
 * series are not this module's.
 */
export const gate = makeModuleGate((kind, key, authData) =>
  kind === "module"
    ? config.moduleFlag({ key }, authData ? { authData } : undefined)
    : config.capabilityFlag({ key }),
);
