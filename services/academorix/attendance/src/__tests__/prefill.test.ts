import { describe, expect, it } from "vitest";

import { prefill } from "../modules/attendance/actions/api.action";

// Spec 057 V.27: `attendance.defaultStatus` decides the unsaved register; a declined RSVP stays excused.
describe("register prefill", () => {
  const s = {
    roster: [{ athleteId: "a" }, { athleteId: "b" }, { athleteId: "c" }],
    confirmed: ["a"],
    declined: ["c"],
  } as unknown as Parameters<typeof prefill>[0];
  const statuses = (def?: "rsvp" | "present" | "absent") => prefill(s, def).map((m) => m.status);

  it("follows RSVPs by default", () => {
    expect(statuses()).toEqual(["present", "absent", "excused"]);
  });
  it("marks everyone present or absent when the academy says so", () => {
    expect(statuses("present")).toEqual(["present", "present", "excused"]);
    expect(statuses("absent")).toEqual(["absent", "absent", "excused"]);
  });
});
