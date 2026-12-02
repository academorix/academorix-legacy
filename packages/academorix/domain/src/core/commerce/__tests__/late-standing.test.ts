import { describe, expect, it } from "vitest";

import { lateStanding } from "../late-standing";

const TODAY = "2026-12-02";

describe("lateStanding (ACA-2678)", () => {
  it("is null with no invoices", () => {
    expect(lateStanding([], TODAY)).toBeNull();
  });

  it("is null when nothing is past due: due today or later is not late", () => {
    expect(
      lateStanding(
        [
          { dueOn: "2026-12-02", dueMinor: 5_000 },
          { dueOn: "2026-12-20", dueMinor: 9_000 },
        ],
        TODAY,
      ),
    ).toBeNull();
  });

  it("counts whole days from the oldest late due day and sums the late amounts", () => {
    expect(
      lateStanding(
        [
          { dueOn: "2026-11-20", dueMinor: 12_000 },
          { dueOn: "2026-11-30", dueMinor: 3_050 },
          { dueOn: "2026-12-10", dueMinor: 99_999 },
        ],
        TODAY,
      ),
    ).toEqual({ oldestDueOn: "2026-11-20", daysLate: 12, overdueMinor: 15_050 });
  });

  it("one day after the due day is 1 day late", () => {
    expect(lateStanding([{ dueOn: "2026-12-01", dueMinor: 100 }], TODAY)?.daysLate).toBe(1);
  });

  it("ignores an invoice with nothing owed, however old", () => {
    expect(
      lateStanding(
        [
          { dueOn: "2026-01-01", dueMinor: 0 },
          { dueOn: "2026-11-30", dueMinor: 700 },
        ],
        TODAY,
      ),
    ).toEqual({ oldestDueOn: "2026-11-30", daysLate: 2, overdueMinor: 700 });
  });

  it("refuses a fractional amount (integer minor units only)", () => {
    expect(() => lateStanding([{ dueOn: "2026-11-30", dueMinor: 10.5 }], TODAY)).toThrow(
      /integer minor units/,
    );
  });
});
