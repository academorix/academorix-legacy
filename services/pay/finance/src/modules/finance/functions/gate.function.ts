import { config } from "~encore/clients";

import { tenantCaller } from "#lib/authz";
import { makeModuleGate, makeMoneyGate } from "#lib/module-gate";
import type { Caller } from "../actions/op.action";

/** Finance's money gate (ACA-2235): expenses need the `expenses` module. */
export const moneyGate = makeMoneyGate((kind, key, authData) => {
  const opts = authData ? { authData } : undefined;
  return kind === "module"
    ? config.moduleFlag({ key }, opts)
    : config.capabilityFlag({ key }, opts);
});

/**
 * Finance's module gate (ACA-2583): `payroll` (pay profiles, the payroll preview and pay runs) and
 * `financeOps` (the P&L and budget edits) refuse with `module_off` while off for the academy.
 * The finance overview, the budget list and the ledger journal export stay open: the Reports page
 * (`reports`, on at the pilot; its Finance › Budgets tab reads the overview) reads them, and the
 * overview is a named exception in flags.gates.ts (CTO ruling Dev3, 28 Nov 2026). The staff file
 * belongs to `staff`, never `payroll`.
 */
export const gate = makeModuleGate((kind, key, authData) =>
  kind === "module"
    ? config.moduleFlag({ key }, authData ? { authData } : undefined)
    : config.capabilityFlag({ key }),
);

/**
 * The caller of an expenses endpoint, after the `expenses` module gate: with the module off for the
 * academy the endpoint refuses with `money_module_off` before it reads or writes anything.
 * Internal endpoints (jobs, retention, erasure, the demo world) stay ungated.
 */
export async function expensesCaller(): Promise<Caller> {
  const a = tenantCaller();
  await moneyGate.requireModule("expenses", a.tenantID);
  return a;
}
