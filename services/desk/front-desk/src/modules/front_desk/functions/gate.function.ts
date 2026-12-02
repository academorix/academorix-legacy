import { tenancy } from "~encore/clients";

import { makeTypeGate } from "#lib/module-gate";

/*
 * The front desk's business-type gate (CTO ruling 2, ACA-2583): every exposed front-desk endpoint
 * refuses with `module_off` for an academy whose business type leaves out reception (an academy,
 * a club), unless an operator added `frontDesk` to the type for the academy. tenancy answers,
 * never config. Named `gate`: the generated endpoints' `meta.module` calls `gate.requireModule`.
 * Rules: services/platform/service-kit/module-gate.ts.
 */
export const gate = makeTypeGate(
  async (tenantId) => (await tenancy.typeModules({ tenantId })).academy,
);
