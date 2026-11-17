import { describe, expect, it } from "vitest";

import { missedOf } from "../missed-rule.function";

/* Missed sessions for Academorix AI (phase 4 coach `missed_sessions`), the pure part. */

const m = (eventId: string, athleteId: string, status: string) => ({ eventId, athleteId, status });

describe("missedOf", () => {
  it("lists trailing unexcused streaks per team at or above the threshold, longest first", () => {
    const regs = [
      { eventId: "e3", teamId: "t1" },
      { eventId: "e2", teamId: "t1" },
      { eventId: "e1", teamId: "t1" },
    ];
    const out = missedOf(
      regs,
      [
        m("e3", "a", "absent"),
        m("e2", "a", "absent"),
        m("e1", "a", "absent"),
        m("e3", "b", "absent"),
        m("e2", "b", "present"),
        m("e3", "c", "excused"),
        m("e2", "c", "absent"),
        m("e1", "c", "absent"),
      ],
      2,
    );
    expect(out).toEqual([
      { athleteId: "a", teamId: "t1", streak: 3, absences: 3, lastMissedEventId: "e3" },
    ]);
  });

  it("an excused absence ends the streak; nothing below the threshold is listed", () => {
    expect(missedOf([{ eventId: "e1", teamId: "t1" }], [m("e1", "a", "absent")], 2)).toEqual([]);
  });
});
