import { config } from "~encore/clients";

import { makeModuleGate, makeMoneyGate } from "../../../../../../platform/service-kit/module-gate";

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

/**
 * Facilities' money gate (ACA-2235): use and money by space and the off-peak price suggestions (`space-money.ts`,
 * ACA-1495) refuse with `money_module_off` while the `payments` module is off for the academy. Their own flag
 * (`facilities.spaceMoney`, off everywhere) is checked first.
 */
export const moneyGate = makeMoneyGate((kind, key) =>
  kind === "module" ? config.moduleFlag({ key }) : config.capabilityFlag({ key }),
);
