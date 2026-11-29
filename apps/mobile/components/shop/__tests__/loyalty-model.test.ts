import { describe, expect, it } from "vitest";

import {
  loyaltyFacts,
  loyaltyIsEmpty,
  MAX_STAMP_CELLS,
  pointsPercent,
  pointsToGo,
  stampCells,
  stampsToGo,
} from "../loyalty-model";

describe("loyaltyFacts", () => {
  it("carries exactly five facts and never a child, a surname, a photo or a birth date", () => {
    const facts = loyaltyFacts({
      academyName: "Oryx",
      stamps: { earned: 3, goal: 8 },
      points: { balance: 120, nextRewardAt: 200 },
      rewardTitle: "Water bottle",
      ...({ childName: "Omar", lastName: "Khalid", dateOfBirth: "2015-01-01" } as object),
    });
    expect(Object.keys(facts).sort()).toEqual(
      ["academyName", "points", "rewardReady", "rewardTitle", "stamps"].sort(),
    );
    expect(JSON.stringify(facts)).not.toMatch(/Omar|Khalid|2015/);
  });

  it("takes the reward flag from the caller and never works it out", () => {
    expect(loyaltyFacts({ academyName: "A", stamps: { earned: 8, goal: 8 } }).rewardReady).toBe(
      false,
    );
    expect(loyaltyFacts({ academyName: "A", rewardReady: true }).rewardReady).toBe(true);
  });

  it("keeps whole numbers and a goal of at least one", () => {
    const f = loyaltyFacts({
      academyName: "A",
      stamps: { earned: -2, goal: 0 },
      points: { balance: 4.7, nextRewardAt: 0 },
    });
    expect(f.stamps).toEqual({ earned: 0, goal: 1 });
    expect(f.points).toEqual({ balance: 4, nextRewardAt: 1 });
  });
});

describe("stamps and points", () => {
  it("lights one cell per stamp earned, never more than the goal", () => {
    expect(stampCells({ earned: 3, goal: 5 })).toEqual([true, true, true, false, false]);
    expect(stampCells({ earned: 9, goal: 5 })).toEqual([true, true, true, true, true]);
  });

  it("draws at most the cell limit and lights the share earned", () => {
    const cells = stampCells({ earned: 10, goal: 20 });
    expect(cells).toHaveLength(MAX_STAMP_CELLS);
    expect(cells.filter(Boolean)).toHaveLength(6);
  });

  it("counts what is left", () => {
    expect(stampsToGo({ earned: 3, goal: 8 })).toBe(5);
    expect(stampsToGo({ earned: 9, goal: 8 })).toBe(0);
    expect(pointsToGo({ balance: 120, nextRewardAt: 200 })).toBe(80);
    expect(pointsToGo({ balance: 120, nextRewardAt: null })).toBeNull();
    expect(pointsPercent({ balance: 50, nextRewardAt: 200 })).toBe(25);
    expect(pointsPercent({ balance: 500, nextRewardAt: 200 })).toBe(100);
    expect(pointsPercent({ balance: 5, nextRewardAt: null })).toBe(0);
  });

  it("is empty only when nothing is earned and no reward is ready", () => {
    expect(
      loyaltyIsEmpty(
        loyaltyFacts({ academyName: "A", stamps: { earned: 0, goal: 8 }, points: { balance: 0 } }),
      ),
    ).toBe(true);
    expect(loyaltyIsEmpty(loyaltyFacts({ academyName: "A", stamps: { earned: 1, goal: 8 } }))).toBe(
      false,
    );
    expect(loyaltyIsEmpty(loyaltyFacts({ academyName: "A", rewardReady: true }))).toBe(false);
  });
});
