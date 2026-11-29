import { describe, expect, it } from "vitest";
import { compareToDemand, type DemandEvidence } from "../demand";
import { SAMPLE_ASSUMPTIONS, evaluateOption } from "../economics";
import { CONCEPT_LINE, type PlanOption } from "../types";

const pitch = { kind: "football", name: "Pitch", w: 60, d: 40, parts: 2 };
const A: PlanOption = {
  key: "A",
  label: "Football first",
  spaces: [pitch, { kind: "futsal", name: "Pitch 2", w: 40, d: 20 }],
};
const evidence: DemandEvidence = {
  waitingList: 31,
  enquiries: 0,
  hireRequests: 22,
  groups: [
    { label: "U10 Boys", count: 14 },
    { label: "U12 Girls", count: 9 },
    { label: "Mini Kickers", count: 8 },
  ],
  period: "last month",
};

describe("compareToDemand", () => {
  const base = compareToDemand(evaluateOption(A, SAMPLE_ASSUMPTIONS, "base"), evidence);

  it("says the plain sentence with the numbers from the data", () => {
    expect(base.sentence).toBe(
      "448 members is what option A can hold, not what you will get. Your waiting list is 31.",
    );
  });

  it("groups thousands in the sentence", () => {
    const big = compareToDemand(evaluateOption(A, SAMPLE_ASSUMPTIONS, "base"), {
      ...evidence,
      waitingList: 1234,
    });
    expect(big.sentence).toContain("Your waiting list is 1,234.");
  });

  it("follows the scenario: cautious A holds 240", () => {
    const c = compareToDemand(evaluateOption(A, SAMPLE_ASSUMPTIONS, "cautious"), evidence);
    expect(c.capacity.membersItCanHold).toBe(240);
    expect(c.capacity.scenario).toBe("cautious");
    expect(c.sentence.startsWith("240 members is what option A can hold")).toBe(true);
  });

  it("keeps capacity and demand apart: no field in common, no demand number in capacity and the reverse", () => {
    const capKeys = Object.keys(base.capacity);
    const demKeys = Object.keys(base.demand);
    expect(capKeys.filter((k) => demKeys.includes(k))).toEqual([]);
    expect(base.capacity.membersItCanHold).toBe(448);
    expect(base.capacity).not.toHaveProperty("waitingList");
    expect(base.capacity).not.toHaveProperty("enquiries");
    expect(base.capacity).not.toHaveProperty("hireRequests");
    expect(base.demand).not.toHaveProperty("membersItCanHold");
    expect(base.demand).not.toHaveProperty("placesOfferedPerWeek");
    expect(base.demand.waitingList).toBe(31);
    expect(base.demand.hireRequests).toBe(22);
  });

  it("passes the group words through and carries the concept line", () => {
    expect(base.demand.groups.map((g) => g.count)).toEqual([14, 9, 8]);
    expect(base.demand.period).toBe("last month");
    expect(base.conceptLine).toBe(CONCEPT_LINE);
  });

  it("demand is never added to or subtracted from capacity", () => {
    const more = compareToDemand(evaluateOption(A, SAMPLE_ASSUMPTIONS, "base"), {
      ...evidence,
      waitingList: 500,
    });
    expect(more.capacity).toEqual(base.capacity);
  });

  it("refuses a number that is not a whole count", () => {
    const e = evaluateOption(A, SAMPLE_ASSUMPTIONS, "base");
    expect(() => compareToDemand(e, { ...evidence, waitingList: -1 })).toThrow(RangeError);
    expect(() => compareToDemand(e, { ...evidence, hireRequests: 1.5 })).toThrow(RangeError);
  });
});
