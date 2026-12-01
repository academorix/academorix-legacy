import { describe, expect, it } from "vitest";

import { GUEST_ROLE_REFUSED, guestGrantProblem } from "../actions/org-guests-rule";

/* Giving an organization role to a guest (option A, FIG-88; org-guests-rule.ts). */

const strict = { ssoRequired: true, verifiedDomains: ["elitegroup.ae"] };

describe("granting a role in an organization that requires single sign-on", () => {
  it("refuses an off-domain guest offered admin or owner", () => {
    for (const role of ["admin", "owner"])
      expect(guestGrantProblem({ ...strict, email: "auditor@kpmg.example", role })).toBe(
        GUEST_ROLE_REFUSED,
      );
  });

  it("lets an off-domain guest be a viewer", () => {
    expect(
      guestGrantProblem({ ...strict, email: "auditor@kpmg.example", role: "viewer" }),
    ).toBeNull();
  });

  it("lets an on-domain member hold any role", () => {
    for (const role of ["owner", "admin", "viewer"])
      expect(guestGrantProblem({ ...strict, email: "mariam@elitegroup.ae", role })).toBeNull();
  });

  it("re-classifies when the guest's domain is verified", () => {
    const email = "sara@elitegroup.sa";
    expect(guestGrantProblem({ ...strict, email, role: "admin" })).toBe(GUEST_ROLE_REFUSED);
    expect(
      guestGrantProblem({
        ssoRequired: true,
        verifiedDomains: ["elitegroup.ae", "elitegroup.sa"],
        email,
        role: "admin",
      }),
    ).toBeNull();
  });

  it("changes nothing where single sign-on is not required, or no domain is verified", () => {
    expect(
      guestGrantProblem({ ...strict, ssoRequired: false, email: "x@kpmg.example", role: "owner" }),
    ).toBeNull();
    expect(
      guestGrantProblem({
        ssoRequired: true,
        verifiedDomains: [],
        email: "x@kpmg.example",
        role: "admin",
      }),
    ).toBeNull();
  });
});
