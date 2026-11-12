import { describe, expect, it } from "vitest";
import { tenancy } from "~encore/clients";

import { authAs, grant, testSlug } from "../../lib/testing";

/*
 * The demo seed's policy step (row 60a): a fresh academy gets terms, refund and privacy published
 * as version 1 by the owner persona; a second run adds nothing. The platform starter flag is
 * untouched (starterAvailable stays false).
 */

describe("demo policies", () => {
  it("publishes three starter versions once, and a rerun adds nothing", async () => {
    const t = await tenancy.provisionTenant({
      accountId: null,
      accountName: "polseed group",
      slug: testSlug("polseed"),
      name: "polseed academy",
      businessType: "academy",
      brandColor: "#123456",
      reportingCurrency: "AED",
      sports: [],
      flags: {},
      scopeConfig: { enabled: ["academy", "branch", "team"] },
    });
    const owner = authAs({
      tenantID: t.tenantId,
      grants: [grant("owner", t.rootPath)],
      name: "Reem Aziz",
    });
    const req = {
      tenantId: t.tenantId,
      publishedBy: owner.userID,
      publishedByName: "Reem Aziz",
      contactEmail: "hello@example.com",
    };

    expect((await tenancy.seedDemoPolicies(req)).published).toBe(3);
    const first = await tenancy.policies({ authData: owner });
    expect(first.starterAvailable).toBe(false);
    expect(first.policies.map((p) => p.kind)).toEqual(["terms", "refund", "privacy"]);
    for (const p of first.policies) {
      expect(p.published?.version).toBe(1);
      expect(p.published?.body.trim().length).toBeGreaterThan(0);
      expect(p.published?.publishedByName).toBe("Reem Aziz");
      expect(p.draft?.body).toBe(p.published?.body);
    }

    expect((await tenancy.seedDemoPolicies(req)).published).toBe(0);
    for (const kind of ["terms", "refund", "privacy"]) {
      const { versions } = await tenancy.policyVersions({ kind }, { authData: owner });
      expect(versions.map((v) => v.version)).toEqual([1]);
    }
  });
});
