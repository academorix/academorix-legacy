import { describe, expect, it } from "vitest";

import { pickAttendance } from "../attendance-pick";

describe("pickAttendance", () => {
  it("returns the newly selected mark", () => {
    expect(pickAttendance(new Set(["late"]), "present")).toBe("late");
  });
  it("ignores the mark already recorded", () => {
    expect(pickAttendance(new Set(["present"]), "present")).toBeNull();
  });
  it("ignores an empty or unknown selection", () => {
    expect(pickAttendance(new Set(), "absent")).toBeNull();
    expect(pickAttendance(new Set(["bogus"]), "absent")).toBeNull();
  });
  it("picks the new key when the old one is still in the set", () => {
    expect(pickAttendance(["present", "excused"], "present")).toBe("excused");
  });
});
