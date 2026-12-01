import { describe, expect, it } from "vitest";

import {
  statusNotices,
  statusRecipients,
  statusWordChange,
} from "../functions/status-notices.function";

/*
 * NL8, special category: an injury or clearance tells the family and the athlete's coaches the
 * status word only, and only when the word changed. No child name, no free text, no diagnosis.
 */

const AT = "2026-11-11T10:00:00.000Z";
const ok = { status: "available", clearance: "valid" };
const injured = { status: "injured", clearance: "valid" };
const audience = {
  guardianUserIds: ["usr_mum", "usr_dad"],
  athleteUserId: "usr_kid",
  age: 12,
  teamIds: ["tea_u12"],
};
const staff = [
  { userId: "usr_coach", kind: "staff", teamIds: ["tea_u12"] },
  { userId: "usr_other_coach", kind: "staff", teamIds: ["tea_u14"] },
  { userId: "usr_medic", kind: "staff", teamIds: [] },
  { userId: "usr_mum", kind: "guardian", teamIds: [] },
];

describe("availability status notices", () => {
  it("counts a change of status word, or the clearance coming back into date, nothing else", () => {
    expect(statusWordChange(ok, injured)).toBe("injured");
    expect(statusWordChange(injured, { status: "cleared", clearance: "valid" })).toBe("cleared");
    expect(statusWordChange(injured, ok)).toBe("available");
    expect(statusWordChange({ status: "available", clearance: "expired" }, ok)).toBe(
      "clearance_valid",
    );
    // A second injury while injured, or a clearance going out of date: no notice.
    expect(statusWordChange(injured, injured)).toBeNull();
    expect(statusWordChange(ok, { status: "available", clearance: "expired" })).toBeNull();
  });

  it("reaches the guardians and the athlete's own coaches, never other staff or the recorder", () => {
    expect(statusRecipients(audience, staff, "usr_medic").sort()).toEqual([
      "usr_coach",
      "usr_dad",
      "usr_mum",
    ]);
    expect(statusRecipients(audience, staff, "usr_coach")).not.toContain("usr_coach");
  });

  it("reaches an athlete of 18 or over themself, never a minor", () => {
    expect(statusRecipients(audience, staff, "usr_medic")).not.toContain("usr_kid");
    expect(statusRecipients({ ...audience, age: 18 }, staff, "usr_medic")).toContain("usr_kid");
  });

  it("carries no child name, no free text and no diagnosis: the status word and ids only", () => {
    const out = statusNotices({
      recordId: "inj_1",
      athleteId: "ath_1",
      before: ok,
      after: injured,
      recipientUserIds: ["usr_mum", "usr_coach"],
      at: AT,
    });
    expect(out).toHaveLength(2);
    for (const i of out) {
      expect(i).toMatchObject({
        category: "progress",
        kind: "injury_status",
        title: "Availability update",
        body: "An athlete's availability status changed. Open the app for the status.",
        data: { athleteId: "ath_1", status: "injured" },
      });
      expect(Object.keys(i.data).sort()).toEqual(["athleteId", "status"]);
      const s = JSON.stringify(i);
      for (const leak of ["Hamstring", "strain", "not cleared", "Dana", "restriction", "Dr "])
        expect(s).not.toContain(leak);
    }
  });

  it("says nothing when the word didn't change", () => {
    expect(
      statusNotices({
        recordId: "inj_2",
        athleteId: "ath_1",
        before: injured,
        after: injured,
        recipientUserIds: ["usr_mum"],
        at: AT,
      }),
    ).toEqual([]);
  });
});
