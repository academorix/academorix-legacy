import { describe, expect, it } from "vitest";

import type { StaffCredential } from "../credentials";
import {
  TRAINING_ENTRY_MAX_MINUTES,
  TRAINING_TARGET_MAX_MINUTES,
  TRAINING_TITLE_MAX,
  checkTrainingEntry,
  checkTrainingTarget,
  isCalendarDay,
  isCurrentCredential,
  trainingProgress,
} from "../training-hours";

/*
 * ACA-1507, training hours against a staff credential: whole minutes within bounds, a short title,
 * a real day from the credential's issue date to today, the newest credential of its kind only,
 * and the progress against the academy's target.
 */

const cred = (over: Partial<StaffCredential> = {}): StaffCredential => ({
  id: "crd_a",
  staffId: "stf_1",
  kind: "safeguarding_training",
  issuer: "Academy",
  referenceLast4: "1234",
  issuedOn: "2026-03-31",
  expiresOn: "2027-03-31",
  verifiedBy: "usr_1",
  ...over,
});

const TODAY = "2026-11-29";

describe("checkTrainingEntry", () => {
  it("takes whole minutes, a trimmed title and a day in the cycle", () => {
    expect(
      checkTrainingEntry(
        { minutes: 120, title: "  Online course:   Safer recruitment ", doneOn: "2026-11-28" },
        cred(),
        TODAY,
      ),
    ).toEqual({
      ok: true,
      minutes: 120,
      title: "Online course: Safer recruitment",
      doneOn: "2026-11-28",
    });
  });

  it("refuses minutes that are not whole, too few or too many", () => {
    for (const minutes of [0, -5, 1.5, TRAINING_ENTRY_MAX_MINUTES + 1, "60", null])
      expect(
        checkTrainingEntry({ minutes, title: "Course", doneOn: TODAY }, cred(), TODAY),
      ).toEqual({ ok: false, problem: "minutes" });
    expect(
      checkTrainingEntry(
        { minutes: TRAINING_ENTRY_MAX_MINUTES, title: "Course", doneOn: TODAY },
        cred(),
        TODAY,
      ).ok,
    ).toBe(true);
  });

  it("refuses an empty or long title", () => {
    for (const title of ["", "   ", "x".repeat(TRAINING_TITLE_MAX + 1), 7])
      expect(checkTrainingEntry({ minutes: 60, title, doneOn: TODAY }, cred(), TODAY)).toEqual({
        ok: false,
        problem: "title",
      });
  });

  it("refuses a day that is not real, in the future or before the credential was issued", () => {
    expect(
      checkTrainingEntry({ minutes: 60, title: "C", doneOn: "2026-02-30" }, cred(), TODAY),
    ).toEqual({ ok: false, problem: "date" });
    expect(
      checkTrainingEntry({ minutes: 60, title: "C", doneOn: "2026-11-30" }, cred(), TODAY),
    ).toEqual({ ok: false, problem: "future" });
    expect(
      checkTrainingEntry({ minutes: 60, title: "C", doneOn: "2026-03-30" }, cred(), TODAY),
    ).toEqual({ ok: false, problem: "before_issue" });
    expect(isCalendarDay("2028-02-29")).toBe(true);
    expect(isCalendarDay("2027-02-29")).toBe(false);
  });
});

describe("checkTrainingTarget", () => {
  it("whole minutes from 0 to the maximum, or none", () => {
    expect(checkTrainingTarget(360)).toBe(360);
    expect(checkTrainingTarget(0)).toBe(0);
    expect(checkTrainingTarget(null)).toBeNull();
    expect(checkTrainingTarget(TRAINING_TARGET_MAX_MINUTES + 1)).toBeUndefined();
    expect(checkTrainingTarget(-1)).toBeUndefined();
    expect(checkTrainingTarget(2.5)).toBeUndefined();
    expect(checkTrainingTarget("360")).toBeUndefined();
  });
});

describe("isCurrentCredential", () => {
  it("only the newest credential of its kind for the person", () => {
    const old = cred({ id: "crd_old", expiresOn: "2026-03-31", issuedOn: "2025-03-31" });
    const now = cred({ id: "crd_now" });
    const other = cred({ id: "crd_x", staffId: "stf_2", expiresOn: "2030-01-01" });
    const all = [old, now, other];
    expect(isCurrentCredential(all, now)).toBe(true);
    expect(isCurrentCredential(all, old)).toBe(false);
    expect(isCurrentCredential(all, other)).toBe(true);
  });
});

describe("trainingProgress", () => {
  const entries = [
    { minutes: 120, doneOn: "2026-05-01" },
    { minutes: 120, doneOn: "2026-09-01" },
    { minutes: 600, doneOn: "2026-01-01" },
  ];

  it("counts the cycle only, against the target", () => {
    expect(trainingProgress(entries, cred(), 360)).toEqual({
      minutesLogged: 240,
      minutesRequired: 360,
      minutesToGo: 120,
      state: "to_go",
    });
    expect(trainingProgress(entries, cred(), 240).state).toBe("done");
    expect(trainingProgress(entries, cred(), 200)).toMatchObject({ minutesToGo: 0, state: "done" });
  });

  it("with no target there is nothing to go", () => {
    expect(trainingProgress(entries, cred(), null)).toEqual({
      minutesLogged: 240,
      minutesRequired: null,
      minutesToGo: 0,
      state: "no_target",
    });
    expect(trainingProgress([], cred(), 0).state).toBe("no_target");
  });
});
