import { describe, expect, it } from "vitest";

import { trainingStreak } from "../training-streak.function";

describe("trainingStreak", () => {
  it("is zero with no registers", () => {
    expect(trainingStreak([])).toEqual({ current: 0, best: 0 });
  });

  it("counts present and late in a row from the newest register", () => {
    expect(trainingStreak(["present", "late", "present", "absent", "present"])).toEqual({
      current: 3,
      best: 3,
    });
  });

  it("an excused session neither extends nor ends the streak", () => {
    expect(trainingStreak(["present", "excused", "present", "absent"])).toEqual({
      current: 2,
      best: 2,
    });
  });

  it("a newest absence resets the current streak but keeps the best", () => {
    expect(trainingStreak(["absent", "present", "present", "present", "absent", "late"])).toEqual({
      current: 0,
      best: 3,
    });
  });

  it("best can come from an older run", () => {
    expect(trainingStreak(["present", "absent", "present", "present", "late", "present"])).toEqual({
      current: 1,
      best: 4,
    });
  });
});
