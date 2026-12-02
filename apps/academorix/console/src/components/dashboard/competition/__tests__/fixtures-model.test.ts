import type { FixtureView } from "@academorix/api";
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { countPlayedIn, countResultDue, countUpcoming, isResultDue } from "../fixtures-model";

const NOW = Date.parse("2026-11-19T12:00:00Z");

const fixture = (over: Partial<FixtureView>): FixtureView =>
  ({
    status: "scheduled",
    canEnterResult: true,
    startsAt: "2026-11-20T10:00:00Z",
    ...over,
  }) as FixtureView;

describe("isResultDue", () => {
  it("is due when a scheduled fixture of ours has started and the person may enter it", () => {
    assert.equal(isResultDue(fixture({ startsAt: "2026-11-19T09:00:00Z" }), NOW), true);
  });

  it("is not due before the start", () => {
    assert.equal(isResultDue(fixture({ startsAt: "2026-11-19T15:00:00Z" }), NOW), false);
  });

  it("is not due when the server says the person cannot enter a result", () => {
    assert.equal(
      isResultDue(fixture({ startsAt: "2026-11-19T09:00:00Z", canEnterResult: false }), NOW),
      false,
    );
  });

  it("is not due once the fixture is completed, cancelled or postponed", () => {
    for (const status of ["completed", "cancelled", "postponed"] as const)
      assert.equal(isResultDue(fixture({ status, startsAt: "2026-11-19T09:00:00Z" }), NOW), false);
  });
});

describe("countUpcoming", () => {
  it("counts scheduled fixtures that have not started, the start itself included", () => {
    const rows = [
      fixture({ startsAt: "2026-11-19T12:00:00Z" }),
      fixture({ startsAt: "2026-11-21T12:00:00Z" }),
      fixture({ startsAt: "2026-11-18T12:00:00Z" }),
      fixture({ status: "cancelled", startsAt: "2026-11-22T12:00:00Z" }),
    ];
    assert.equal(countUpcoming(rows, NOW), 2);
  });

  it("is zero for no rows", () => {
    assert.equal(countUpcoming([], NOW), 0);
  });
});

describe("countResultDue", () => {
  it("counts only the fixtures whose result is due", () => {
    const rows = [
      fixture({ startsAt: "2026-11-18T09:00:00Z" }),
      fixture({ startsAt: "2026-11-18T09:00:00Z", canEnterResult: false }),
      fixture({ startsAt: "2026-11-25T09:00:00Z" }),
    ];
    assert.equal(countResultDue(rows, NOW), 1);
  });
});

describe("countPlayedIn", () => {
  const monthOf = (startsAt: string) => startsAt.slice(0, 7);

  it("counts completed fixtures that started in the month", () => {
    const rows = [
      fixture({ status: "completed", startsAt: "2026-11-03T10:00:00Z" }),
      fixture({ status: "completed", startsAt: "2026-11-17T10:00:00Z" }),
      fixture({ status: "completed", startsAt: "2026-10-30T10:00:00Z" }),
      fixture({ status: "scheduled", startsAt: "2026-11-30T10:00:00Z" }),
    ];
    assert.equal(countPlayedIn(rows, "2026-11", monthOf), 2);
  });

  it("reads the month through the caller's mapping", () => {
    const rows = [fixture({ status: "completed", startsAt: "2026-11-30T22:00:00Z" })];
    assert.equal(
      countPlayedIn(rows, "2026-12", () => "2026-12"),
      1,
    );
  });
});
