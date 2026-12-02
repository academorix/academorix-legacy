import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { summariseRollover } from "../season-rollover-model";

const item = (
  id: string,
  action: "create" | "skip",
  athletes: number,
  reason: string | null = null,
) => ({ sourceTeamId: id, action, reason, athletes });

describe("summariseRollover", () => {
  it("totals teams and athletes by what the server will do", () => {
    const s = summariseRollover([
      item("a", "create", 12),
      item("b", "create", 8),
      item("c", "skip", 5, "already exists"),
      item("d", "skip", 3, "already exists"),
      item("e", "skip", 1, "no age group"),
    ]);
    assert.equal(s.creating, 2);
    assert.equal(s.skipped, 3);
    assert.equal(s.athletesMoving, 20);
    assert.equal(s.athletesStaying, 9);
    assert.deepEqual(s.skippedByReason, [
      { reason: "already exists", teams: 2, athletes: 8 },
      { reason: "no age group", teams: 1, athletes: 1 },
    ]);
  });

  it("is empty for an empty plan", () => {
    const s = summariseRollover([]);
    assert.equal(s.creating, 0);
    assert.deepEqual(s.skippedByReason, []);
  });
});
