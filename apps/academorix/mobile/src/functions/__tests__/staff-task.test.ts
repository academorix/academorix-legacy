import { describe, expect, it } from "vitest";

import type { WorkspaceProfile } from "../staff.function";
import { durationSince, staffTaskProfile } from "../staff-task-model.function";

const held = (...p: WorkspaceProfile[]) => new Set<WorkspaceProfile>(p);

describe("staffTaskProfile", () => {
  it("names the profile that owns the task when several are held", () => {
    expect(staffTaskProfile("approval_decided", held("desk", "manager"))).toBe("manager");
    expect(staffTaskProfile("clearance_recorded", held("manager", "back_office"))).toBe(
      "back_office",
    );
    expect(staffTaskProfile("check_in", held("manager", "desk"))).toBe("desk");
  });
  it("falls back to any held profile and is null without one", () => {
    expect(staffTaskProfile("expense_decided", held("desk"))).toBe("desk");
    expect(staffTaskProfile("expense_decided", held())).toBeNull();
  });
});

describe("durationSince", () => {
  it("is whole milliseconds and never negative", () => {
    expect(durationSince(1_000, 1_250.4)).toBe(250);
    expect(durationSince(2_000, 1_000)).toBe(0);
  });
});
