import { newPublicId } from "@academorix/db";
import { describe, expect, it } from "vitest";

import { ownershipDedupe } from "../actions/ownership-dedupe";

/* ACA-2774: an ownership change's dedupe fits its event, or the change is refused. */

describe("ownershipDedupe", () => {
  const transfer = newPublicId("ownershipTransfer");
  const grant = newPublicId("grant");

  it("a transfer raises offered, handed_over and received only", () => {
    for (const e of ["offered", "handed_over", "received"])
      expect(ownershipDedupe(transfer, e)).toEqual({ transfer });
    for (const e of ["removed", "owners_changed", "nope"])
      expect(ownershipDedupe(transfer, e)).toBeNull();
  });

  it("an owner grant given tells received and owners_changed", () => {
    const d = `${grant}:given`;
    expect(ownershipDedupe(d, "received")).toEqual({ grant, change: "given" });
    expect(ownershipDedupe(d, "owners_changed")).toEqual({ grant, change: "given" });
    expect(ownershipDedupe(d, "removed")).toBeNull();
    expect(ownershipDedupe(d, "offered")).toBeNull();
    expect(ownershipDedupe(d, "handed_over")).toBeNull();
  });

  it("an owner grant removed tells removed and owners_changed", () => {
    const d = `${grant}:revoked`;
    expect(ownershipDedupe(d, "removed")).toEqual({ grant, change: "revoked" });
    expect(ownershipDedupe(d, "owners_changed")).toEqual({ grant, change: "revoked" });
    expect(ownershipDedupe(d, "received")).toBeNull();
    expect(ownershipDedupe(d, "offered")).toBeNull();
  });

  it("refuses anything else", () => {
    for (const d of [
      "",
      grant,
      `${grant}:changed`,
      `${grant}:given:extra`,
      `${transfer}:given`,
      `${newPublicId("user")}:given`,
      "grt_nope:revoked",
    ])
      for (const e of ["received", "removed", "owners_changed"])
        expect(ownershipDedupe(d, e)).toBeNull();
  });
});
