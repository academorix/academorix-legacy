import { config } from "~encore/clients";

import { makeModuleGate } from "#lib/module-gate";

/**
 * Payroll's module gate (ACA-2583, moved with the carve): `payroll` (pay profiles, the payroll
 * preview and pay runs) refuses with `module_off` while off for the academy.
 */
export const gate = makeModuleGate((kind, key, authData) =>
  kind === "module"
    ? config.moduleFlag({ key }, authData ? { authData } : undefined)
    : config.capabilityFlag({ key }),
);
