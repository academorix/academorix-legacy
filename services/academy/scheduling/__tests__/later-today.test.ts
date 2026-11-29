import { zonedWallToUtc } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import { laterTodayAt, TZ } from "../test-world";

/*
 * The test world's "a session later today" (test-world.ts `laterTodayAt`): always after now and
 * still today in the academy's zone, including the last minutes of the Dubai day, when the old
 * helper answered 23:55 after 23:55 and the API refused a session in the past.
 */

const at = (wall: string, seconds = 0) =>
  zonedWallToUtc(`2026-11-12T${wall}`, TZ).getTime() + seconds * 1_000;
const startOf = (wall: string) => at(wall);

describe("laterTodayAt", () => {
  it("is at least nine minutes ahead on a 5-minute mark in the day", () => {
    expect(laterTodayAt(at("09:00"))).toBe("09:10");
    expect(laterTodayAt(at("17:42", 30))).toBe("17:55");
    expect(laterTodayAt(at("23:40"))).toBe("23:50");
  });

  it("late in the day, stays after now and before midnight", () => {
    for (const [wall, s] of [
      ["23:46", 0],
      ["23:50", 0],
      ["23:55", 30],
      ["23:57", 10],
      ["23:58", 40],
    ] as const) {
      const now = at(wall, s);
      const hhmm = laterTodayAt(now);
      expect(hhmm, `${wall}:${s}`).not.toBeNull();
      expect(startOf(hhmm!), `${wall}:${s}`).toBeGreaterThanOrEqual(now + 15_000);
      expect(hhmm! <= "23:59", `${wall}:${s}`).toBe(true);
    }
    expect(laterTodayAt(at("23:46"))).toBe("23:50");
    expect(laterTodayAt(at("23:57", 10))).toBe("23:58");
  });

  it("answers null in the last seconds, never a time already past", () => {
    expect(laterTodayAt(at("23:58", 50))).toBeNull();
    expect(laterTodayAt(at("23:59", 30))).toBeNull();
  });
});
