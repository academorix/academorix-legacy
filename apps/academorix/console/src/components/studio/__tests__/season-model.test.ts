import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  buildSeasonLoad,
  buildSeasonWeeks,
  phaseBands,
  placedFromSummaries,
  phaseForWeek,
  localDayOf,
  weekIndexOf,
} from "../season-model";

describe("season weeks", () => {
  it("builds Monday-first weeks across the dates", () => {
    const w = buildSeasonWeeks("2026-09-02", "2026-09-22"); // Wed .. Tue
    assert.deepEqual(
      w.map((x) => x.startsOn),
      ["2026-08-31", "2026-09-07", "2026-09-14", "2026-09-21"],
    );
  });
  it("is empty when the season ends before it starts", () => {
    assert.deepEqual(buildSeasonWeeks("2026-09-02", "2026-08-01"), []);
  });
  it("derives pre-season, competition and transition", () => {
    assert.equal(phaseForWeek(0, 40), "pre_season");
    assert.equal(phaseForWeek(20, 40), "competition");
    assert.equal(phaseForWeek(39, 40), "transition");
    assert.equal(phaseForWeek(1, 2), "competition");
    const bands = phaseBands(buildSeasonWeeks("2026-09-01", "2027-05-31"));
    assert.deepEqual(
      bands.map((b) => b.phase),
      ["pre_season", "competition", "transition"],
    );
  });
});

describe("season load", () => {
  const weeks = buildSeasonWeeks("2026-09-07", "2026-09-27");
  it("places plans by week and sums minutes and load", () => {
    assert.equal(weekIndexOf(weeks, "2026-09-09T16:00:00Z"), 0);
    assert.equal(weekIndexOf(weeks, "2026-09-20T10:00:00Z"), 1);
    assert.equal(weekIndexOf(weeks, "2026-10-20T10:00:00Z"), -1);
    const { rows, outside, peak } = buildSeasonLoad(weeks, [
      { planId: "a", title: "A", startsAt: "2026-09-09T16:00:00Z", minutes: 60, load: 180 },
      { planId: "b", title: "B", startsAt: "2026-09-11T16:00:00Z", minutes: 60, load: 240 },
      { planId: "c", title: "C", startsAt: "2026-09-16T16:00:00Z", minutes: 90, load: 210 },
      { planId: "d", title: "D", startsAt: "2027-01-01T16:00:00Z", minutes: 60, load: 60 },
    ]);
    assert.equal(rows[0]!.sessions, 2);
    assert.equal(rows[0]!.load, 420);
    assert.equal(rows[0]!.minutes, 120);
    assert.equal(rows[1]!.load, 210);
    assert.equal(rows[2]!.load, 0);
    assert.equal(peak, 420);
    assert.equal(rows[1]!.share, 0.5);
    assert.equal(outside.length, 1);
  });
});

describe("localDayOf (review of R1-89: weeks follow the academy's day)", () => {
  it("puts Monday 01:00 in Dubai on Monday, not on UTC's Sunday", () => {
    assert.equal(localDayOf("2026-09-13T21:00:00Z", "Asia/Dubai"), "2026-09-14");
    assert.equal(localDayOf("2026-09-13T21:00:00Z", "UTC"), "2026-09-13");
  });
  it("leaves a plain date alone", () => {
    assert.equal(localDayOf("2026-09-14", "Asia/Dubai"), "2026-09-14");
  });
});

describe("placed from summaries", () => {
  it("places attached plans by startsAt and keeps null-load plans at zero", () => {
    const placed = placedFromSummaries([
      { id: "a", title: "A", minutes: 60, startsAt: "2026-09-08T14:00:00Z", load: 140 },
      { id: "b", title: "B", minutes: 0, startsAt: "2026-09-09T14:00:00Z", load: null },
      { id: "c", title: "C", minutes: 45, startsAt: null, load: 90 },
    ]);
    assert.deepEqual(
      placed.map((x) => [x.planId, x.load, x.minutes]),
      [
        ["a", 140, 60],
        ["b", 0, 0],
      ],
    );
    const weeks = buildSeasonWeeks("2026-09-07", "2026-09-20");
    const { rows } = buildSeasonLoad(weeks, placed);
    assert.equal(rows[0]!.load, 140);
    assert.equal(rows[0]!.sessions, 2);
  });
});
