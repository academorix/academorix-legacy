import { tenancy } from "~encore/clients";

import { makeTypeGate } from "#lib/module-gate";

/*
 * The medical service's business-type gate (CTO ruling 2, ACA-2583): `medical` (the card, team
 * status, the roster and the card prompts) and `medicalRecords` (profiles, clearances and injury
 * writes) refuse with `module_off` for an academy whose business type leaves out the medical
 * feature, unless an operator added the module to the type for the academy. tenancy answers, never
 * config, so a config outage never changes a medical read. Rules: services/platform/service-kit/module-gate.ts.
 */
export const gate = makeTypeGate(
  async (tenantId) => (await tenancy.typeModules({ tenantId })).academy,
);
