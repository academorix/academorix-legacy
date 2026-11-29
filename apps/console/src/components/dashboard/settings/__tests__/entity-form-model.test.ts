import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { toEditPatch, toVars, type EntityEditValues } from "../entity-form-model";

const form = (over: Partial<EntityEditValues> = {}): EntityEditValues => ({
  legalName: "  Elite Sports LLC ",
  country: "AE",
  type: "company",
  vatNumber: "100200300400003",
  crNumber: "CN-1",
  address: " Dubai ",
  bankName: "",
  bankAccountName: "",
  iban: "",
  documents: [],
  ...over,
});

describe("toVars", () => {
  it("trims and drops the commercial registration for a sole trader", () => {
    assert.deepEqual(toVars(form({ type: "individual", vatNumber: " " })), {
      legalName: "Elite Sports LLC",
      country: "AE",
      type: "individual",
      vatNumber: null,
      crNumber: null,
      address: "Dubai",
    });
  });
});

describe("toEditPatch", () => {
  it("leaves the IBAN out when the field is blank, so the saved one is kept", () => {
    const patch = toEditPatch(form({ iban: "   " }));
    assert.equal("iban" in patch, false);
  });

  it("sends a typed IBAN and the bank names, blank names clearing", () => {
    const patch = toEditPatch(
      form({
        iban: " AE07 0331 2345 6789 0123 456 ",
        bankName: " Emirates NBD ",
        bankAccountName: "",
      }),
    );
    assert.equal(patch.iban, "AE07 0331 2345 6789 0123 456");
    assert.equal(patch.bankName, "Emirates NBD");
    assert.equal(patch.bankAccountName, null);
    assert.equal(patch.legalName, "Elite Sports LLC");
  });

  it("never sends the VAT number: the VAT answer owns it (review blocker 1)", () => {
    assert.equal("vatNumber" in toEditPatch(form()), false);
    assert.equal("vatNumber" in toEditPatch(form({ vatNumber: "" })), false);
  });

  it("sends the whole document list in order, an empty list clearing it", () => {
    assert.deepEqual(
      toEditPatch(form({ documents: [{ id: "fil_b" }, { id: "fil_a" }] })).documentIds,
      ["fil_b", "fil_a"],
    );
    assert.deepEqual(toEditPatch(form()).documentIds, []);
  });
});
