import { describe, expect, it } from "vitest";

import { gateOffered, staffIdFacts } from "../me-id-model";

describe("staffIdFacts", () => {
  it("carries only the nine ID facts and never a birth date, an address, a phone or medical", () => {
    const facts = staffIdFacts({
      firstName: "Sara",
      lastName: "Hassan",
      userId: "usr_1",
      role: "coach",
      roleLabel: "Head coach",
      academyName: "Oryx",
      // a whole profile may be passed in: only the chosen fields may come out
      ...({
        dateOfBirth: "1990-01-01",
        address: "1 Road",
        phone: "+971500000000",
        medicalNotes: "none",
        photoUrl: "https://x/p.jpg",
      } as object),
    });
    expect(Object.keys(facts).sort()).toEqual(
      [
        "academyName",
        "avatar",
        "firstName",
        "lastName",
        "role",
        "roleLabel",
        "seed",
        "status",
        "validUntil",
      ].sort(),
    );
    expect(JSON.stringify(facts)).not.toMatch(/1990|Road|\+971|p\.jpg/);
    expect(facts.status).toBe("active");
    expect(facts.validUntil).toBeNull();
  });
});

describe("gateOffered", () => {
  it("is offered only for a working ID with a code", () => {
    expect(gateOffered("active", "abc")).toBe(true);
    expect(gateOffered("active", null)).toBe(false);
    expect(gateOffered("active", "")).toBe(false);
    expect(gateOffered("suspended", "abc")).toBe(false);
    expect(gateOffered("ended", "abc")).toBe(false);
  });
});
