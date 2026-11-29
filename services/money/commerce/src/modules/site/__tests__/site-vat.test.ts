import { beforeAll, describe, expect, it } from "vitest";
import { commerce, tenancy } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "../../../../../../lib/testing";

/*
 * The website's VAT facts (sites revamp wave 3g): the currency is the academy's invoicing currency,
 * the same rule as its invoices: the invoicing entity's country currency, else the academy's own
 * settings currency. It was a literal "AED" for an academy with no entity (sites-rc1-unit M01).
 */

async function academy(tag: string) {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `${tag} group`,
    slug: testSlug(tag),
    name: `${tag} academy`,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "branch", "team"] },
  });
  const owner = authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] });
  return { ...t, owner };
}

let A: Awaited<ReturnType<typeof academy>>;
let B: Awaited<ReturnType<typeof academy>>;

beforeAll(async () => {
  A = await academy("svfa");
  B = await academy("svfb");
});

describe("commerce siteVatFacts currency", () => {
  it("default settings: unconfirmed, no rate, AED", async () => {
    expect(await commerce.siteVatFacts({ tenantId: A.tenantId })).toEqual({
      status: "unconfirmed",
      rateBps: null,
      currency: "AED",
    });
  });

  it("an academy with no entity gets its own settings currency", async () => {
    await commerce.updateCommerceSettings(
      { idempotencyKey: idem(), patch: { currency: "KWD" } },
      { authData: A.owner },
    );
    expect((await commerce.siteVatFacts({ tenantId: A.tenantId })).currency).toBe("KWD");
  });

  it("a second academy is unaffected", async () => {
    expect((await commerce.siteVatFacts({ tenantId: B.tenantId })).currency).toBe("AED");
  });

  it("an invoicing entity's country currency wins, as on its invoices", async () => {
    const e = await tenancy.createBusinessEntity(
      {
        idempotencyKey: idem(),
        legalName: "Site Vat Academy LLC",
        country: "AE",
        type: "company",
        vatNumber: "100123456700003",
        crNumber: "CN-1234567",
        address: "Dubai Marina, Dubai",
      },
      { authData: A.owner },
    );
    await tenancy.updateBusinessEntity(
      { idempotencyKey: idem(), id: e.id, patch: { assignedScopeIds: [A.rootScopeId] } },
      { authData: A.owner },
    );
    expect((await commerce.siteVatFacts({ tenantId: A.tenantId })).currency).toBe("AED");
  });
});
