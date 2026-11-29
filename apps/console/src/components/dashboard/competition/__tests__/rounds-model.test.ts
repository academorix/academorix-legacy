import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { FixtureView } from "@academorix/api";

import { currentRound, summariseRounds } from "../rounds-model";

const fx = (status: string, startsAt = "2026-10-01T10:00:00Z") =>
  ({ status, startsAt }) as unknown as FixtureView;

describe("summariseRounds", () => {
  it("orders rounds and derives their state", () => {
    const out = summariseRounds([
      { round: 2, label: "R2", fixtures: [fx("scheduled"), fx("scheduled")] },
      { round: 1, label: "R1", fixtures: [fx("completed"), fx("completed")] },
      { round: 3, label: "R3", fixtures: [fx("completed"), fx("scheduled")] },
      { round: 4, label: "R4", fixtures: [fx("cancelled")] },
    ]);
    assert.deepEqual(
      out.map((r) => [r.round, r.state]),
      [
        [1, "done"],
        [2, "upcoming"],
        [3, "inProgress"],
        [4, "called_off"],
      ],
    );
    assert.equal(out[0]!.completed, 2);
  });
  it("picks the first open round", () => {
    const s = summariseRounds([
      { round: 1, label: "a", fixtures: [fx("completed")] },
      { round: 2, label: "b", fixtures: [fx("scheduled")] },
    ]);
    assert.equal(currentRound(s), 2);
    assert.equal(currentRound([]), null);
  });
});
