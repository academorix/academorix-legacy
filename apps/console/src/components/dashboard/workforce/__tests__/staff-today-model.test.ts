// Academorix file contract:
// Purpose: pins the Staff today widget's figures (W13, ACA-1358).
// Boundary: pure functions only.
// Runtime: node --test

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { WorkforceToday, WorkforceTodayVenue } from "@academorix/api";

import { hoursOf, staffNames, staffTodaySummary } from "../staff-today-model.ts";

/* Figures come from the server's board; names only from the viewer's own staff list. */

const venue = (over: Partial<WorkforceTodayVenue> = {}): WorkforceTodayVenue => ({
  venueId: "res_1",
  expected: 3,
  inCount: 2,
  inStaffIds: ["usr_a", "usr_b"],
  lateCount: 1,
  lateStaffIds: ["usr_c"],
  arrivedLate: 0,
  liveShifts: 2,
  emptyShiftIds: [],
  firstAiderOnSite: true,
  firstAiderStaffIds: ["usr_a"],
  safeguardingLeadOnSite: false,
  coverGaps: ["safeguarding_lead"],
  plannedMinutes: 720,
  workedMinutes: 95,
  ...over,
});

const board = (
  venues: WorkforceTodayVenue[],
  over: Partial<WorkforceToday["board"]["totals"]> = {},
  top: Partial<WorkforceToday> = {},
): WorkforceToday => ({
  date: "2026-11-27",
  timeZone: "Asia/Dubai",
  asOf: "2026-11-27T06:00:00.000Z",
  coverChecked: true,
  truncated: false,
  board: {
    venues,
    totals: {
      expected: 3,
      inCount: 2,
      lateCount: 1,
      emptyShifts: 1,
      liveShifts: 2,
      plannedMinutes: 720,
      workedMinutes: 95,
      workedShare: 132,
      venuesWithoutFirstAider: 0,
      venuesWithoutSafeguardingLead: 1,
      ...over,
    },
  },
  ...top,
});

const names = new Map([
  ["usr_a", "Aida Aider"],
  ["usr_b", "Ben Coach"],
]);

describe("staffTodaySummary", () => {
  it("takes the counts and minutes from the server's totals", () => {
    assert.deepEqual(staffTodaySummary(board([venue()]), names), {
      inCount: 2,
      expected: 3,
      lateCount: 1,
      emptyShifts: 1,
      liveShifts: 2,
      workedMinutes: 95,
      plannedMinutes: 720,
      firstAider: "yes",
      venuesWithoutFirstAider: 0,
      firstAiderNames: ["Aida Aider"],
      moreFirstAiders: 0,
      partial: false,
    });
  });

  it("says no, and at how many venues, when a live venue has no first aider in", () => {
    const s = staffTodaySummary(
      board(
        [venue(), venue({ venueId: "res_2", firstAiderOnSite: false, firstAiderStaffIds: [] })],
        { venuesWithoutFirstAider: 1 },
      ),
      names,
    );
    assert.equal(s.firstAider, "no");
    assert.equal(s.venuesWithoutFirstAider, 1);
  });

  it("says it cannot check when safety did not answer, and none with no live shift", () => {
    const unchecked = board(
      [venue({ firstAiderOnSite: null, firstAiderStaffIds: [] })],
      { venuesWithoutFirstAider: null },
      { coverChecked: false },
    );
    assert.equal(staffTodaySummary(unchecked, names).firstAider, "unknown");
    assert.equal(staffTodaySummary(board([], { liveShifts: 0 }), names).firstAider, "none");
  });

  it("names first aiders only from the viewer's own list; the rest are a count", () => {
    const many = venue({ firstAiderStaffIds: ["usr_a", "usr_b", "usr_x", "usr_y"] });
    const s = staffTodaySummary(board([many]), names, 1);
    assert.deepEqual(s.firstAiderNames, ["Aida Aider"]);
    assert.equal(s.moreFirstAiders, 3);
    // Without the staff list (not the viewer's to read): no names at all, still the yes.
    const blind = staffTodaySummary(board([many]), null);
    assert.deepEqual(blind.firstAiderNames, []);
    assert.equal(blind.moreFirstAiders, 4);
    assert.equal(blind.firstAider, "yes");
  });

  it("counts a first aider in at two venues once, and flags a partial read", () => {
    const s = staffTodaySummary(
      board([venue(), venue({ venueId: "res_2" })], {}, { truncated: true }),
      names,
    );
    assert.deepEqual(s.firstAiderNames, ["Aida Aider"]);
    assert.equal(s.moreFirstAiders, 0);
    assert.equal(s.partial, true);
  });
});

describe("hoursOf and staffNames", () => {
  it("shows minutes as hours with one decimal", () => {
    assert.equal(hoursOf(95), 1.6);
    assert.equal(hoursOf(720), 12);
    assert.equal(hoursOf(0), 0);
  });

  it("maps the staff list by login and skips staff without one", () => {
    const m = staffNames([
      { staff: { userId: "usr_a", displayName: "Aida" } },
      { staff: { userId: null, displayName: "No Login" } },
    ]);
    assert.deepEqual([...(m ?? new Map()).entries()], [["usr_a", "Aida"]]);
    assert.equal(staffNames(undefined), null);
  });
});
