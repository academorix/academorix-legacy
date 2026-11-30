import { config } from "~encore/clients";

import { makeModuleGate, makeMoneyGate } from "../../lib/module-gate";

/** Commerce's money gate (ACA-2235): orders, refunds and returns need the `payments` module. */
export const moneyGate = makeMoneyGate((kind, key, authData) => {
  const opts = authData ? { authData } : undefined;
  return kind === "module"
    ? config.moduleFlag({ key }, opts)
    : config.capabilityFlag({ key }, opts);
});

/**
 * Commerce's module gate (ACA-2583): disputes, resolution cases (staff and family), wallet
 * adjustments and the wallets list, discounts, payment plans and dunning, the ledger summary,
 * finance alerts and returns refuse with `module_off` while `financeOps` is off for the academy.
 * Returns pass the money gate (`payments`) first, then this one: the clients show them under
 * `financeOps`. A family's own wallet balance stays open (it pays invoices, on at the pilot), as
 * does the credit forecast (the finance role's home dashboard reads it).
 */
export const gate = makeModuleGate((kind, key, authData) =>
  kind === "module"
    ? config.moduleFlag({ key }, authData ? { authData } : undefined)
    : config.capabilityFlag({ key }),
);
