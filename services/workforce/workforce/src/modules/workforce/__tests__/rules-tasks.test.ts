import { InvalidInputError } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import {
  cleanTitle,
  isTaskFor,
  resolveDueOn,
  taskTransition,
  TASK_STATES,
  TASK_TITLE_MAX,
} from "../functions/rules-tasks";

/*
 * ACA-1339, the duty-task rules (rules-tasks.ts): pure, no I/O. Written with the slice; run by the
 * batch box-green.
 */

const TZ = "Asia/Dubai"; // UTC+4, no daylight saving

describe("cleanTitle", () => {
  it("trims and keeps the academy's words", () => {
    expect(cleanTitle("  Set out the cones  ")).toBe("Set out the cones");
    expect(cleanTitle("ا".repeat(TASK_TITLE_MAX))).toHaveLength(TASK_TITLE_MAX);
  });

  it("refuses an empty, too long, multi-line or non-text title", () => {
    for (const bad of ["", "   ", "x".repeat(TASK_TITLE_MAX + 1), "Open\nthe store", 42, null])
      expect(() => cleanTitle(bad)).toThrow(InvalidInputError);
  });
});

describe("resolveDueOn", () => {
  it("on a shift: the shift's start date in the academy's zone", () => {
    // 22:30 UTC on the 1st is 02:30 on the 2nd in Dubai.
    const shiftStartsAt = new Date("2026-12-01T22:30:00Z");
    expect(
      resolveDueOn({ shiftStartsAt, dueOn: undefined, timeZone: TZ, today: "2026-11-27" }),
    ).toBe("2026-12-02");
    expect(
      resolveDueOn({ shiftStartsAt, dueOn: "2026-12-02", timeZone: TZ, today: "2026-11-27" }),
    ).toBe("2026-12-02");
  });

  it("on a shift: a different date is refused", () => {
    expect(() =>
      resolveDueOn({
        shiftStartsAt: new Date("2026-12-01T08:00:00Z"),
        dueOn: "2026-12-05",
        timeZone: TZ,
        today: "2026-11-27",
      }),
    ).toThrow(InvalidInputError);
  });

  it("with no shift: required, a real date, today or later", () => {
    const base = { shiftStartsAt: null, timeZone: TZ, today: "2026-11-27" };
    expect(resolveDueOn({ ...base, dueOn: "2026-11-27" })).toBe("2026-11-27");
    expect(resolveDueOn({ ...base, dueOn: "2027-01-03" })).toBe("2027-01-03");
    for (const bad of [undefined, null, "2026-11-26", "2026-02-30", "tomorrow"])
      expect(() => resolveDueOn({ ...base, dueOn: bad })).toThrow(InvalidInputError);
  });
});

describe("isTaskFor", () => {
  const on = new Set(["wsh_1"]);

  it("a named task is only its person's", () => {
    expect(isTaskFor({ staffId: "usr_a", shiftId: null }, "usr_a", on)).toBe(true);
    expect(isTaskFor({ staffId: "usr_b", shiftId: "wsh_1" }, "usr_a", on)).toBe(false);
  });

  it("a shift task with nobody named is for whoever is on the shift now", () => {
    expect(isTaskFor({ staffId: null, shiftId: "wsh_1" }, "usr_a", on)).toBe(true);
    expect(isTaskFor({ staffId: null, shiftId: "wsh_2" }, "usr_a", on)).toBe(false);
    expect(isTaskFor({ staffId: null, shiftId: null }, "usr_a", on)).toBe(false);
  });
});

describe("taskTransition", () => {
  it("knows exactly the three states", () => {
    expect([...TASK_STATES]).toEqual(["open", "done", "cancelled"]);
  });

  it("done ticks an open task; a done one stays; a cancelled one is closed", () => {
    expect(taskTransition("open", "done")).toEqual({ state: "done", changed: true });
    expect(taskTransition("done", "done")).toEqual({ state: "done", changed: false });
    expect(taskTransition("cancelled", "done")).toBe("closed");
  });

  it("reopen unticks a done task; an open one stays; a cancelled one is closed", () => {
    expect(taskTransition("done", "reopen")).toEqual({ state: "open", changed: true });
    expect(taskTransition("open", "reopen")).toEqual({ state: "open", changed: false });
    expect(taskTransition("cancelled", "reopen")).toBe("closed");
  });

  it("cancel withdraws an open task; a cancelled one stays; a done one is closed", () => {
    expect(taskTransition("open", "cancel")).toEqual({ state: "cancelled", changed: true });
    expect(taskTransition("cancelled", "cancel")).toEqual({ state: "cancelled", changed: false });
    expect(taskTransition("done", "cancel")).toBe("closed");
  });
});
