import { describe, expect, it } from "vitest";

import {
  canRequestVerification,
  invoicingEntityFor,
  maskTaxNumber,
  missingTaxDetails,
  verificationBlockers,
  type BusinessEntity,
} from "../entities";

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

  it("lists what blocks verification: tax details, a bank account, then a legal document", () => {
    const documents = [
      { id: "file_1", name: "licence.pdf", mime: "application/pdf", sizeBytes: 5 },
    ];
    expect(verificationBlockers(entity({ ibanMasked: "AE07 •••• 3456", documents }))).toEqual([]);
    expect(verificationBlockers(entity({ documents }))).toEqual(["IBAN"]);
    expect(verificationBlockers(entity({ ibanMasked: "AE07 •••• 3456" }))).toEqual([
      "Legal document",
    ]);
    expect(verificationBlockers(entity({ vatNumber: null, ibanMasked: null }))).toEqual([
      "VAT number",
      "IBAN",
      "Legal document",
    ]);
  });

  it("offers verification only for an active, complete, not-yet-submitted entity", () => {
    const ready = entity({
      ibanMasked: "AE07 •••• 3456",
      documents: [{ id: "file_1", name: "licence.pdf", mime: "application/pdf", sizeBytes: 5 }],
    });
    expect(canRequestVerification(ready)).toBe(true);
    expect(canRequestVerification({ ...ready, verificationStatus: "rejected" })).toBe(true);
    expect(canRequestVerification({ ...ready, verificationStatus: "pending" })).toBe(false);
    expect(canRequestVerification({ ...ready, verificationStatus: "verified" })).toBe(false);
    expect(canRequestVerification({ ...ready, status: "archived" })).toBe(false);
    expect(canRequestVerification(entity({}))).toBe(false);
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
