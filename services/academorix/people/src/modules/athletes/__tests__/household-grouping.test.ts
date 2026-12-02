import { describe, expect, it } from "vitest";

import {
  buildHouseholds,
  householdStanding,
  type HouseholdMember,
} from "../../guardians/functions/household-grouping.function";

/*
 * ACA-2584 (CTO ruling, FIG-88): the Families page counts consents the way the safety coverage
 * report does. Only a yes the guardian gave themself is "given"; a paper form on file and a staff
 * yes migrated from before the ruling are counted apart and never added to it, so a household with
 * paper on file still shows as missing consents (the guardian hasn't answered yet).
 */

const guardian = {
  userId: "usr_mona",
  name: "Mona Nasser",
  email: "mona@example.com",
  phone: null,
  relationship: "mother" as const,
  isPrimary: true,
  isPayer: true,
  communication: { channels: ["email" as const], language: "en" as const },
};

const member = (id: string, consents: HouseholdMember["consents"]): HouseholdMember => ({
  athleteId: id,
  firstName: "Tariq",
  lastName: "Nasser",
  age: 9,
  teams: ["U10"],
  status: "active",
  branches: [],
  balance: null,
  consents,
  guardians: [guardian],
});

describe("householdStanding", () => {
  it("only the guardian's own yes is given; paper and legacy paper apart; no basis is legacy", () => {
    expect(householdStanding({ granted: true, basis: "person" })).toBe("given");
    expect(householdStanding({ granted: true, basis: "paper" })).toBe("paper");
    expect(householdStanding({ granted: true, basis: "paper_legacy" })).toBe("paper_legacy");
    // Fail closed: a yes nobody can attribute is never the guardian's.
    expect(householdStanding({ granted: true })).toBe("paper_legacy");
    expect(householdStanding({ granted: false, basis: "person" })).toBe("not_given");
    expect(householdStanding(undefined)).toBe("not_given");
  });

  it("R4: a legacy tick nobody's name was recorded with is 'not confirmed', never counted", () => {
    expect(householdStanding({ granted: true, basis: "paper_legacy", unattributed: true })).toBe(
      "unconfirmed",
    );
    const [h] = buildHouseholds([
      member("ath_u", { photo: "unconfirmed", medical: "given", transport: "not_given" }),
    ]);
    expect(h?.consents).toEqual({
      status: "partial",
      granted: 1,
      paper: 0,
      paperLegacy: 0,
      total: 3,
    });
  });
});

describe("buildHouseholds consent coverage", () => {
  it("counts the guardian's yes apart from paper, and paper never completes a household", () => {
    const [h] = buildHouseholds([
      member("ath_a", { photo: "given", medical: "paper", transport: "paper_legacy" }),
      member("ath_b", { photo: "given", medical: "given", transport: "not_given" }),
    ]);
    expect(h?.consents).toEqual({
      status: "partial",
      granted: 3,
      paper: 1,
      paperLegacy: 1,
      total: 6,
    });
    const a = h?.children.find((c) => c.athleteId === "ath_a");
    // The child's booleans are the guardian's own yes only.
    expect(a?.consents).toEqual({ photo: true, medical: false, transport: false });
    expect(a?.consentStanding).toEqual({
      photo: "given",
      medical: "paper",
      transport: "paper_legacy",
    });
  });

  it("all paper is not complete: the household still shows under 'consents missing'", () => {
    const [h] = buildHouseholds([
      member("ath_c", { photo: "paper", medical: "paper", transport: "paper" }),
    ]);
    expect(h?.consents.status).toBe("none");
    expect(h?.consents.paper).toBe(3);
  });

  it("every consent given by a guardian is complete", () => {
    const [h] = buildHouseholds([
      member("ath_d", { photo: "given", medical: "given", transport: "given" }),
    ]);
    expect(h?.consents).toMatchObject({ status: "complete", granted: 3, total: 3 });
  });
});
