import { tenancy } from "~encore/clients";

import { idem } from "../../../../lib/testing";
import type { OpsWorld } from "../../../../academy/scheduling/src/__tests__/test-world";

/*
 * Test support for the venue income tests: a quote's VAT rate is the academy's own, from its invoicing entity, so an
 * academy needs one before a quote can be made.
 */

/** An AE company entity with a valid tax number, assigned to the academy's root and registered for VAT from `from`. */
export async function giveEntity(who: OpsWorld, from: string): Promise<string> {
  const as = { authData: who.owner };
  const e = await tenancy.createBusinessEntity(
    {
      idempotencyKey: idem(),
      legalName: "Quote Test Sports LLC",
      country: "AE",
      type: "company",
      vatNumber: "100123456700003",
      crNumber: "CN-1234567",
      address: "Dubai",
    },
    as,
  );
  await tenancy.updateBusinessEntity(
    { idempotencyKey: idem(), id: e.id, patch: { assignedScopeIds: [who.rootScopeId] } },
    as,
  );
  await tenancy.setEntityVatStatus(
    { idempotencyKey: idem(), id: e.id, status: "registered", effectiveFrom: from },
    as,
  );
  return e.id;
}
