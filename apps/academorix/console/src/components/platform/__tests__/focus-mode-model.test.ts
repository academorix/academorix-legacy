import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { FixtureView, RegisterRow, RosterTeam } from "@academorix/api";

import { fixtureDayFocus, percent, registerFocus, rosterFocus } from "../focus-mode-model";

const register = (
  id: string,
  startsAt: string,
  present: number,
  marked: number,
  rosterSize: number,
) =>
  ({
    present,
    marked,
    rosterSize,
    session: { event: { id, startsAt, title: "Training" }, team: { name: "U12" } },
  }) as unknown as RegisterRow;

describe("registerFocus", () => {
  it("counts today's sessions only and orders the bars by start", () => {
    const f = registerFocus(
      [
        register("b", "2026-10-18T17:00:00Z", 8, 10, 12),
        register("a", "2026-10-18T15:00:00Z", 5, 5, 10),
        register("x", "2026-10-17T15:00:00Z", 9, 9, 9),
      ],
      "2026-10-18",
    );
    assert.deepEqual(
      { present: f.present, absent: f.absent, unmarked: f.unmarked, expected: f.expected },
      { present: 13, absent: 2, unmarked: 7, expected: 22 },
    );
    assert.deepEqual(
      f.progress.map((p) => [p.id, p.value, p.max]),
      [
        ["a", 5, 10],
        ["b", 10, 12],
      ],
    );
  });
});

describe("rosterFocus", () => {
  it("splits players by eligibility and gives one bar per team", () => {
    const team = {
      teamId: "t1",
      name: "U14",
      capacity: 16,
      players: [
        { eligibility: "cleared" },
        { eligibility: "clearance_expired" },
        { eligibility: "clearance_unknown" },
        { eligibility: "cleared" },
      ],
    } as unknown as RosterTeam;
    const f = rosterFocus([team]);
    assert.deepEqual([f.players, f.cleared, f.expired, f.unknown], [4, 2, 1, 1]);
    assert.deepEqual(f.progress, [{ id: "t1", label: "U14", value: 4, max: 16 }]);
  });
});

describe("fixtureDayFocus", () => {
  const fx = (p: Partial<FixtureView>) =>
    ({
      competitionId: "c1",
      competitionName: "League",
      status: "scheduled",
      canEnterResult: true,
      outcome: null,
      ...p,
    }) as unknown as FixtureView;
  const now = Date.parse("2026-10-18T18:00:00Z");

  it("counts played, results due and our record for the day", () => {
    const f = fixtureDayFocus(
      [
        fx({ startsAt: "2026-10-18T10:00:00Z", status: "completed", outcome: "win" }),
        fx({ startsAt: "2026-10-18T12:00:00Z", status: "completed", outcome: "loss" }),
        fx({ startsAt: "2026-10-18T16:00:00Z" }),
        fx({ startsAt: "2026-10-18T20:00:00Z", competitionId: "c2", competitionName: "Cup" }),
        fx({ startsAt: "2026-10-19T10:00:00Z", status: "completed", outcome: "draw" }),
      ],
      "2026-10-18",
      now,
    );
    assert.deepEqual(
      [f.fixtures, f.completed, f.resultDue, f.wins, f.draws, f.losses],
      [4, 2, 1, 1, 0, 1],
    );
    assert.deepEqual(
      f.progress.map((p) => [p.id, p.value, p.max]),
      [
        ["c1", 2, 3],
        ["c2", 0, 1],
      ],
    );
  });
});

describe("percent", () => {
  it("never divides by zero and caps at 100", () => {
    assert.equal(percent({ value: 3, max: 0 }), 0);
    assert.equal(percent({ value: 5, max: 4 }), 100);
    assert.equal(percent({ value: 1, max: 3 }), 33);
  });
});
