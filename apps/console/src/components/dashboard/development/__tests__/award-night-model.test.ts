import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { AwardView } from "@academorix/api";

import {
  clampStep,
  flatSteps,
  nightPeriods,
  runningOrder,
  trophyGroups,
} from "../award-night-model";

const mk = (o: Partial<AwardView>): AwardView =>
  ({
    id: "a",
    templateId: "t1",
    templateName: "Milestone",
    kind: "milestone",
    athleteId: "x",
    athleteName: "Zed",
    teamId: null,
    teamName: null,
    level: null,
    period: "September 2026",
    issuedAt: "2026-09-01T00:00:00Z",
    revokedAt: null,
    ...o,
  }) as AwardView;

const data = [
  mk({ id: "1", athleteId: "x", athleteName: "Zed" }),
  mk({ id: "2", athleteId: "y", athleteName: "Amy", teamId: "tm", teamName: "U10" }),
  mk({
    id: "3",
    templateId: "t2",
    templateName: "Player",
    kind: "player_of_month",
    athleteId: "y",
    athleteName: "Amy",
  }),
  mk({ id: "4", athleteId: "x", athleteName: "Zed", revokedAt: "2026-09-02T00:00:00Z" }),
  mk({
    id: "5",
    period: "August 2026",
    athleteId: "z",
    athleteName: "Bo",
    issuedAt: "2026-08-01T00:00:00Z",
  }),
];

describe("award night model", () => {
  it("skips revoked awards in trophies and puts the busiest first", () => {
    const g = trophyGroups(data, "athlete", "No team");
    assert.deepEqual(
      g.map((x) => [x.label, x.awards.length]),
      [
        ["Amy", 2],
        ["Bo", 1],
        ["Zed", 1],
      ],
    );
    assert.equal(
      trophyGroups(data, "team", "No team").find((x) => x.key === "none")?.label,
      "No team",
    );
  });
  it("lists periods newest first", () => {
    assert.deepEqual(nightPeriods(data), ["September 2026", "August 2026"]);
  });
  it("sorts periods by their earliest award date, not by their name", () => {
    const rows = [
      mk({ id: "p1", period: "Autumn", issuedAt: "2026-10-01T00:00:00Z" }),
      mk({ id: "p2", period: "Autumn", issuedAt: "2026-11-05T00:00:00Z" }),
      mk({ id: "p3", period: "Summer", issuedAt: "2026-06-01T00:00:00Z" }),
      mk({ id: "p4", period: null, issuedAt: "2026-12-01T00:00:00Z" }),
    ];
    assert.deepEqual(nightPeriods(rows), ["", "Autumn", "Summer"]);
  });
  it("orders a night with the headline award last and numbers it", () => {
    const groups = runningOrder(data, "September 2026");
    assert.deepEqual(
      groups.map((g) => g.kind),
      ["milestone", "player_of_month"],
    );
    assert.deepEqual(
      flatSteps(groups).map((s) => [s.position, s.award.id]),
      [
        [1, "2"],
        [2, "1"],
        [3, "3"],
      ],
    );
  });
  it("clamps the presenter position", () => {
    assert.equal(clampStep(-1, 3), 0);
    assert.equal(clampStep(9, 3), 2);
    assert.equal(clampStep(1, 0), 0);
  });
});
