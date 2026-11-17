import { describe, expect, it } from "vitest";

import { attendanceEventId, chargeable, settle, type SettleMark } from "../outcomes.function";

const EVT = "evt_01";

describe("attendance outcomes (spec 058 E.13)", () => {
  it("the outcome id is stable per (event, athlete, revision) and differs across revisions", () => {
    expect(attendanceEventId(EVT, "ath_1", 0)).toBe(attendanceEventId(EVT, "ath_1", 0));
    expect(attendanceEventId(EVT, "ath_1", 1)).not.toBe(attendanceEventId(EVT, "ath_1", 0));
    expect(attendanceEventId(EVT, "ath_2", 0)).not.toBe(attendanceEventId(EVT, "ath_1", 0));
  });

  it("present and late are chargeable; absent and excused are not", () => {
    expect(["present", "late", "absent", "excused"].map(chargeable)).toEqual([
      true,
      true,
      false,
      false,
    ]);
  });

  it("first submit records every mark once; settling again publishes nothing", () => {
    const marks: SettleMark[] = [
      { athleteId: "ath_1", status: "present", revision: 0, recordedStatus: null },
      { athleteId: "ath_2", status: "absent", revision: 0, recordedStatus: null },
    ];
    const first = settle(EVT, marks);
    expect(first.map((o) => [o.kind, o.athleteId, o.status])).toEqual([
      ["recorded", "ath_1", "present"],
      ["recorded", "ath_2", "absent"],
    ]);
    expect(settle(EVT, marks)).toEqual([]);
  });

  it("a changed recorded mark supersedes the previous id and bumps the revision", () => {
    const marks: SettleMark[] = [
      { athleteId: "ath_1", status: "present", revision: 0, recordedStatus: null },
    ];
    const [rec] = settle(EVT, marks);
    marks[0]!.status = "absent";
    const [cor] = settle(EVT, marks);
    expect(cor).toMatchObject({
      kind: "corrected",
      previousStatus: "present",
      status: "absent",
      revision: 1,
      supersedesId: rec!.id,
    });
    expect(cor!.id).toBe(attendanceEventId(EVT, "ath_1", 1));
    expect(marks[0]).toMatchObject({ revision: 1, recordedStatus: "absent" });
  });
});
