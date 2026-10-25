import { describe, expect, it } from "vitest";

import { buildHouseholds, type HouseholdMember } from "./household-grouping";

// CON-045: the household is named after the primary guardian's last name, not "everything after the first word".
describe("household name", () => {
  const member = (guardian: Partial<HouseholdMember["guardians"][number]>): HouseholdMember =>
    ({
      athleteId: "ath_1",
      firstName: "Omar",
      lastName: "Test",
      age: 9,
      teams: [],
      status: "active",
      branches: [],
      balance: null,
      consents: { photo: false, medical: false, transport: false },
      guardians: [
        {
          userId: "usr_1",
          name: "Layla Al Haddad",
          email: "l@example.com",
          phone: null,
          relationship: "mother",
          isPrimary: true,
          isPayer: false,
          communication: { channels: [], language: "en" },
          ...guardian,
        },
      ],
    }) as unknown as HouseholdMember;

  it("uses the guardian's last name", () => {
    expect(buildHouseholds([member({ lastName: "Al Haddad" })])[0]!.name).toBe(
      "Al Haddad household",
    );
  });
  it("falls back to the name after the first word", () => {
    expect(buildHouseholds([member({})])[0]!.name).toBe("Al Haddad household");
  });
});
