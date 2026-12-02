// Academorix file contract:
// Purpose: pins the pass map's pure rules: mean spots, circle sizes, flipping to attack left to right, one line per pair, and the ranking.
// Boundary: pure functions only; no React, no network.
// Runtime: node --test
// Governing contract: apps/academorix/docs/src/internal/adr/0041-video-analysis-pipeline.md

import type { VideoPassMap } from "@academorix/api";
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  attacksPositiveX,
  NODE_MAX_R,
  NODE_MIN_R,
  passMapScene,
  passRanking,
} from "../pass-map-model";

const pitch = { lengthM: 100, widthM: 60 };
const player = (trackId: string, passes: number, number: number | null = null) => ({
  trackId,
  number,
  label: number === null ? trackId : `#${number}`,
  passes,
  placed: passes,
  linked: 0,
  received: 0,
  avgLengthM: null,
});
const pass = (trackId: string, xM: number, yM: number) => ({
  tMs: 0,
  trackId,
  from: { xM, yM },
  to: null,
  toTrackId: null,
  lengthM: null,
  confidence: 0.9,
});
const map: Pick<VideoPassMap, "pitch" | "passes" | "players"> = {
  pitch,
  passes: [pass("t1", 10, 10), pass("t1", 30, 20), pass("t2", 50, 30)],
  players: [player("t1", 2, 7), player("t2", 1), player("t3", 4)],
};

describe("passMapScene", () => {
  it("places each player at the mean of their pass spots, sized by passes, and counts the unplaced", () => {
    const s = passMapScene(map, null, true);
    const t1 = s.nodes.find((n) => n.trackId === "t1");
    assert.deepEqual([t1?.xM, t1?.yM], [20, 15]);
    assert.equal(s.nodes.length, 2);
    assert.equal(s.unplaced, 1);
    assert.ok(t1 && t1.r > NODE_MIN_R && t1.r < NODE_MAX_R);
  });
  it("flips the pitch when our side attacked towards the low end", () => {
    const t1 = passMapScene(map, null, false).nodes.find((n) => n.trackId === "t1");
    assert.deepEqual([t1?.xM, t1?.yM], [80, 45]);
  });
  it("draws one line per pair of placed players, both directions together, weighted by the busiest", () => {
    const s = passMapScene(
      map,
      [
        { fromTrackId: "t1", toTrackId: "t2", period: 0, count: 3 },
        { fromTrackId: "t2", toTrackId: "t1", period: 0, count: 1 },
        { fromTrackId: "t1", toTrackId: "t3", period: 0, count: 9 },
        { fromTrackId: "t1", toTrackId: "t2", period: 1, count: 5 },
      ],
      true,
    );
    assert.equal(s.lines.length, 1);
    assert.equal(s.lines[0]?.count, 4);
    assert.equal(s.lines[0]?.weight, 1);
  });
  it("draws no lines without edges", () => {
    assert.deepEqual(passMapScene(map, null, true).lines, []);
  });
});

describe("passRanking", () => {
  it("orders by passes, drops players with none and sizes bars against the top", () => {
    const r = passRanking([...map.players, player("t4", 0)]);
    assert.deepEqual(
      r.map((x) => x.trackId),
      ["t3", "t1", "t2"],
    );
    assert.equal(r[0]?.share, 1);
    assert.equal(r[2]?.share, 0.25);
  });
  it("cuts the list at the limit", () => {
    assert.equal(passRanking(map.players, 2).length, 2);
  });
});

describe("attacksPositiveX", () => {
  it("is true for the home side", () => {
    assert.equal(attacksPositiveX("home"), true);
    assert.equal(attacksPositiveX("away"), false);
  });
});
