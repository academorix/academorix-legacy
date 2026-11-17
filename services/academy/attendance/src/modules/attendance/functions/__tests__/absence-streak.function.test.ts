import { describe, expect, it } from "vitest";

import { absenceStreaks, alertThreshold, streaksToAlert } from "../absence-streak.function";

const m = (eventId: string, athleteId: string, status: string) => ({ eventId, athleteId, status });

describe("absence streaks (2.61)", () => {
  it("two absences in a row reach a threshold of 2 — once", () => {
    // newest first: e2, e1
    const s = absenceStreaks(["e2", "e1"], [m("e2", "a", "absent"), m("e1", "a", "absent")], ["a"]);
    expect(streaksToAlert(s, 2)).toEqual(["a"]);
    // a third absence in the same streak does not fire again
    const s3 = absenceStreaks(
      ["e3", "e2", "e1"],
      [m("e3", "a", "absent"), m("e2", "a", "absent"), m("e1", "a", "absent")],
      ["a"],
    );
    expect(streaksToAlert(s3, 2)).toEqual([]);
  });

  it("present, late or excused resets the streak", () => {
    for (const reset of ["present", "late", "excused"]) {
      const s = absenceStreaks(
        ["e3", "e2", "e1"],
        [m("e3", "a", "absent"), m("e2", "a", reset), m("e1", "a", "absent")],
        ["a"],
      );
      expect(s.get("a"), reset).toBe(1);
      expect(streaksToAlert(s, 2)).toEqual([]);
    }
  });

  it("after a reset, two more absences fire again", () => {
    const s = absenceStreaks(
      ["e5", "e4", "e3", "e2", "e1"],
      [
        m("e5", "a", "absent"),
        m("e4", "a", "absent"),
        m("e3", "a", "present"),
        m("e2", "a", "absent"),
        m("e1", "a", "absent"),
      ],
      ["a"],
    );
    expect(streaksToAlert(s, 2)).toEqual(["a"]);
  });

  it("a register without the athlete's mark is skipped", () => {
    const s = absenceStreaks(
      ["e3", "e2", "e1"],
      [m("e3", "a", "absent"), m("e1", "a", "absent")],
      ["a"],
    );
    expect(s.get("a")).toBe(2);
  });

  it("threshold is clamped to 2–10, default 2", () => {
    expect(alertThreshold(undefined)).toBe(2);
    expect(alertThreshold(1)).toBe(2);
    expect(alertThreshold(4)).toBe(4);
    expect(alertThreshold(99)).toBe(10);
    expect(alertThreshold("3")).toBe(2);
  });
});
