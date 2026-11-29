import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  coachForm,
  coachFormProblems,
  coachSaveInput,
  nextWindow,
  rateMinor,
  sameCoachForm,
} from "../coach-form";

const coach = {
  availability: [
    { weekday: 3, from: "17:00", to: "19:00", branchName: "North" },
    { weekday: 1, from: "16:00", to: "18:00", branchName: "North" },
  ],
  hourlyRate: { amountMinor: 12_050, currency: "AED" },
};

describe("coachForm", () => {
  it("drops the branch name, sorts by day and shows the rate in major units", () => {
    assert.deepEqual(coachForm(coach), {
      windows: [
        { weekday: 1, from: "16:00", to: "18:00" },
        { weekday: 3, from: "17:00", to: "19:00" },
      ],
      rate: "120.50",
    });
  });
  it("uses the currency's exponent (BHD has three decimals)", () => {
    assert.equal(
      coachForm({ availability: [], hourlyRate: { amountMinor: 15_000, currency: "BHD" } }).rate,
      "15.000",
    );
  });
});

describe("nextWindow", () => {
  it("starts an empty day at 16:00 for an hour", () => {
    assert.deepEqual(nextWindow([], 2), { weekday: 2, from: "16:00", to: "17:00" });
  });
  it("starts after the day's last window", () => {
    assert.deepEqual(nextWindow(coachForm(coach).windows, 1), {
      weekday: 1,
      from: "18:00",
      to: "19:00",
    });
  });
  it("never runs past 23:59", () => {
    assert.deepEqual(nextWindow([{ weekday: 5, from: "21:00", to: "23:30" }], 5), {
      weekday: 5,
      from: "23:00",
      to: "23:59",
    });
  });
});

describe("rateMinor", () => {
  it("converts major units to integer minor units", () => {
    assert.equal(rateMinor("120.5", "AED"), 12_050);
    assert.equal(rateMinor("0", "AED"), 0);
    assert.equal(rateMinor("1.234", "BHD"), 1_234);
  });
  it("refuses blanks, negatives and text", () => {
    for (const bad of ["", " ", "-1", "abc"]) assert.equal(rateMinor(bad, "AED"), null);
  });
});

describe("coachFormProblems + coachSaveInput", () => {
  it("flags overlapping windows on a day and an invalid rate", () => {
    assert.deepEqual(
      coachFormProblems(
        {
          windows: [
            { weekday: 1, from: "16:00", to: "18:00" },
            { weekday: 1, from: "17:00", to: "19:00" },
          ],
          rate: "-5",
        },
        "AED",
      ),
      { windows: true, rate: true },
    );
  });
  it("flags a window that ends before it starts", () => {
    assert.equal(
      coachFormProblems({ windows: [{ weekday: 2, from: "18:00", to: "17:00" }], rate: "1" }, "AED")
        .windows,
      true,
    );
  });
  it("builds the save payload in minor units", () => {
    const form = { ...coachForm(coach), rate: "150" };
    assert.deepEqual(coachFormProblems(form, "AED"), { windows: false, rate: false });
    assert.deepEqual(coachSaveInput(form, "AED"), {
      availability: form.windows,
      hourlyRate: { amountMinor: 15_000, currency: "AED" },
    });
  });
  it("an empty week is valid (the coach takes no private sessions)", () => {
    assert.deepEqual(coachFormProblems({ windows: [], rate: "100" }, "AED"), {
      windows: false,
      rate: false,
    });
  });
});

describe("sameCoachForm", () => {
  it("ignores window order and rate whitespace", () => {
    const a = coachForm(coach);
    assert.ok(sameCoachForm(a, { windows: [...a.windows].reverse(), rate: ` ${a.rate} ` }));
    assert.ok(!sameCoachForm(a, { ...a, rate: "99" }));
  });
});
