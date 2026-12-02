/**
 * @file dob-resync-rule.test.ts
 * @description The pure half of the birth date resync (ACA-2584 f2): what counts as a readable
 * date from people, what a run fills or leaves empty, and that its audit line holds counts only.
 */
import { describe, expect, it } from "vitest";

import {
  DOB_RESYNC,
  DOB_RESYNCED,
  dobResyncAudit,
  planDobResync,
  readableBirthDate,
} from "../modules/safety/functions/dob-resync-rule";

describe("readableBirthDate", () => {
  it("takes a real calendar day, with or without a time part", () => {
    expect(readableBirthDate("2014-06-02")).toBe("2014-06-02");
    expect(readableBirthDate("2014-06-02T00:00:00.000Z")).toBe("2014-06-02");
    expect(readableBirthDate(" 2012-02-29 ")).toBe("2012-02-29");
  });

  it("refuses anything missing, malformed or impossible", () => {
    for (const v of [
      undefined,
      null,
      "",
      "   ",
      "15/01/2015",
      "2015-1-5",
      "2015-13-45",
      "2015-02-30",
      "2013-02-29",
      20140602,
    ])
      expect(readableBirthDate(v)).toBeNull();
  });
});

describe("planDobResync", () => {
  it("fills from people's readable date and counts the rest as left empty", () => {
    const plan = planDobResync(
      ["ath_a", "ath_b", "ath_c", "ath_d"],
      new Map<string, unknown>([
        ["ath_a", "2014-06-02"],
        ["ath_b", ""],
        ["ath_c", "15/01/2015"],
        ["ath_x", "2010-01-01"],
      ]),
    );
    expect(plan).toEqual({
      fill: [{ athleteId: "ath_a", dateOfBirth: "2014-06-02" }],
      leftEmpty: 3,
    });
  });

  it("plans nothing for nothing empty", () => {
    expect(planDobResync([], new Map([["ath_a", "2014-06-02"]]))).toEqual({
      fill: [],
      leftEmpty: 0,
    });
  });
});

describe("dobResyncAudit", () => {
  it("is counts only on the resync itself: no athlete id, no date", () => {
    const line = dobResyncAudit({ empty: 3, filled: 2, leftEmpty: 1 });
    expect(line.action).toBe(DOB_RESYNCED);
    expect(line.target).toEqual({ type: "consistency_check", id: DOB_RESYNC, label: null });
    expect(line.changes).toEqual([
      { field: "filled", after: 2, class: "internal" },
      { field: "left_empty", after: 1, class: "internal" },
    ]);
    expect(JSON.stringify(line)).not.toMatch(/\d{4}-\d{2}-\d{2}|ath_/);
  });
});
