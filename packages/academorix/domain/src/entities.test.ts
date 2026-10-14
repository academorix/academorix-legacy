import { describe, expect, it } from "vitest";

import {
  invoicingEntityFor,
  maskTaxNumber,
  missingTaxDetails,
  type BusinessEntity,
} from "./entities";

const entity = (over: Partial<BusinessEntity>): BusinessEntity => ({
  id: "ent_a",
  accountId: "acc_1",
  legalName: "Elite Sports LLC",
  country: "AE",
  type: "company",
  vatNumber: "100200300400003",
  crNumber: "CN-123456",
  address: "Dubai",
  status: "active",
  assignedScopeIds: [],
  ...over,
});

describe("business entities", () => {
  it("flags missing tax details by country and type", () => {
    expect(missingTaxDetails(entity({}))).toEqual([]);
    expect(missingTaxDetails(entity({ vatNumber: null }))).toEqual(["VAT number"]);
    expect(missingTaxDetails(entity({ type: "individual", crNumber: null }))).toEqual([]);
    expect(missingTaxDetails(entity({ country: "GB", vatNumber: null, crNumber: null }))).toEqual([
      "Commercial registration",
    ]);
  });

  it("masks all but the last four characters", () => {
    expect(maskTaxNumber("100200300400003")).toBe("••••••••0003");
    expect(maskTaxNumber("1234")).toBe("1234");
    expect(maskTaxNumber(null)).toBe("—");
  });

  it("inherits the invoicing entity from the nearest ancestor", () => {
    const org = entity({ id: "ent_org", assignedScopeIds: ["scp_org"] });
    const branch = entity({ id: "ent_branch", assignedScopeIds: ["scp_b1"] });
    expect(invoicingEntityFor("scp_b1", ["scp_org"], [org, branch])).toEqual({
      entity: branch,
      inheritedFrom: null,
    });
    expect(invoicingEntityFor("scp_b2", ["scp_org"], [org, branch])).toEqual({
      entity: org,
      inheritedFrom: "scp_org",
    });
    expect(invoicingEntityFor("scp_b2", ["scp_org"], [{ ...org, status: "archived" }])).toBeNull();
  });
});
