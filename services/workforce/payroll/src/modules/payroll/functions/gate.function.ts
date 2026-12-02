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

/**
 * The `payroll` module gate for this service's internal endpoints (ACA-2800): refuses with
 * `module_off` while the module is off for the academy. Every endpoint of `payroll.action.ts` starts
 * with it, as defence in depth behind the exposed finance endpoints that call them (those gate
 * `payroll` too). The module-gates checker maps the gate call through this helper (the `payroll`
 * row's `calls` in `flags.gates.ts`), so these internal endpoints need no row path of their own.
 *
 * @param tenantID - The caller's academy (`tenantCaller().tenantID`).
 */
export async function requirePayrollModule(tenantID: string): Promise<void> {
  await gate.requireModule("payroll", tenantID);
}
