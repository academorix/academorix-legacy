import { config } from "~encore/clients";

import { makeMoneyGate } from "../../lib/module-gate";

/** Commerce's money gate (ACA-2235): orders, refunds and returns need the `payments` module. */
export const moneyGate = makeMoneyGate((kind, key) =>
  kind === "module" ? config.moduleFlag({ key }) : config.capabilityFlag({ key }),
);
