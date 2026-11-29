import { describe, expect, it } from "vitest";
import { commerce, tenancy } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "../../../../lib/testing";

/*
 * The website's VAT facts come from the academy's root scope as tenancy knows it, not from
 * commerce having seen the academy (b21 trace, site-vat.test.ts): an academy whose only money fact
 * is its invoicing entity in tenancy (no commerce write, so no `known_tenants` row) still gets its
 * Finance VAT status, rate and currency, and a second read answers the same.
 */

async function freshAcademy(tag: string) {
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

describe("commerce siteVatFacts for an academy commerce has never seen", () => {
  it("a VAT-registered AE entity on the root: registered, 5%, AED", async () => {
    const C = await freshAcademy("svfc");
    const e = await tenancy.createBusinessEntity(
      {
        idempotencyKey: idem(),
        legalName: "Site Vat Fresh Academy LLC",
        country: "AE",
        type: "company",
        vatNumber: "100123456700003",
        crNumber: "CN-7654321",
        address: "Al Barsha, Dubai",
      },
      { authData: C.owner },
    );
    await tenancy.updateBusinessEntity(
      { idempotencyKey: idem(), id: e.id, patch: { assignedScopeIds: [C.rootScopeId] } },
      { authData: C.owner },
    );
    const expected = { status: "registered", rateBps: 500, currency: "AED" };
    expect(await commerce.siteVatFacts({ tenantId: C.tenantId })).toEqual(expected);
    // The root tenancy answered is remembered; the next read takes it from commerce's own row.
    expect(await commerce.siteVatFacts({ tenantId: C.tenantId })).toEqual(expected);
  });

  it("no entity yet: unconfirmed, no rate, the settings currency (no scope-not-found)", async () => {
    const D = await freshAcademy("svfd");
    expect(await commerce.siteVatFacts({ tenantId: D.tenantId })).toEqual({
      status: "unconfirmed",
      rateBps: null,
      currency: "AED",
    });
  });
});
