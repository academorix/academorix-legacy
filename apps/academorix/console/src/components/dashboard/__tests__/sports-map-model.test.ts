import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { REGISTRY_SPORTS } from "@academorix/domain";

import { buildSportMapRows, sportRules, words } from "../sports-map-model";

describe("buildSportMapRows", () => {
  it("has one row per registry sport, in registry order, with no overlay", () => {
    const rows = buildSportMapRows(undefined);
    assert.deepEqual(
      rows.map((r) => r.sportKey),
      [...REGISTRY_SPORTS],
    );
    assert.equal(rows.length, 10);
    assert.ok(rows.every((r) => r.enabled === null && r.teamCount === null));
  });
  it("joins the academy's overlay by sport key", () => {
    const rows = buildSportMapRows([
      { sportKey: "swimming", enabled: true, activeEnrollments: 12, teamCount: 3 },
    ] as never);
    const swim = rows.find((r) => r.sportKey === "swimming");
    assert.deepEqual([swim?.enabled, swim?.activeEnrollments, swim?.teamCount], [true, 12, 3]);
    assert.equal(rows.find((r) => r.sportKey === "football")?.enabled, null);
  });
});

describe("sportRules", () => {
  it("shows match points for head-to-head results and placing points for times", () => {
    for (const key of REGISTRY_SPORTS) {
      const r = sportRules(key);
      if (r.result === "score" || r.result === "sets") assert.ok(r.points);
      else assert.equal(r.points, null);
    }
    assert.ok(sportRules("swimming").placingPoints.length > 0);
  });
});

describe("words", () => {
  it("turns a code into words", () => {
    assert.equal(words("TIME_TRIALS"), "Time trials");
    assert.equal(words("full_pitch"), "Full pitch");
  });
});
