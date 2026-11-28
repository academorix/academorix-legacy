import { config } from "~encore/clients";

import { makeMoneyGate } from "../../lib/module-gate";

/** Commerce's money gate (ACA-2235): orders, refunds and returns need the `payments` module. */
export const moneyGate = makeMoneyGate((kind, key, authData) => {
  const opts = authData ? { authData } : undefined;
  return kind === "module"
    ? config.moduleFlag({ key }, opts)
    : config.capabilityFlag({ key }, opts);
});
