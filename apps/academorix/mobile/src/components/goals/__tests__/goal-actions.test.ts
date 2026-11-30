import { describe, expect, it } from "vitest";

import { GOAL_ACTIONS, isGoalAction } from "../goal-actions";

describe("isGoalAction", () => {
  it("accepts every goal action", () => {
    for (const action of GOAL_ACTIONS) expect(isGoalAction(action)).toBe(true);
  });

  it("rejects anything else a deep link could carry", () => {
    for (const value of ["approve", "", "CHECKIN", undefined, ["cheer"], 1])
      expect(isGoalAction(value)).toBe(false);
  });
});
