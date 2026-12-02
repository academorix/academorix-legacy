// Academorix file contract:
// Purpose: pins the Overview tab's pure rules: five-minute windows, the confidence words, the involvement ranking and the confirmed goals.
// Boundary: pure functions only; no React, no network.
// Runtime: node --test
// Governing contract: apps/academorix/docs/src/internal/adr/0041-video-analysis-pipeline.md

import type { VideoEventView, VideoIdentities } from "@academorix/api";
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  confidenceBand,
  confirmedGoals,
  involvementRanking,
  OVERVIEW_BUCKET_MS,
  overviewTimeline,
} from "../overview-model";

const ev = (over: Partial<VideoEventView>): VideoEventView => ({
  id: "vme_1",
  kind: "pass",
  tMs: 1000,
  trackId: "t1",
  xM: 1,
  yM: 2,
  confidence: 0.9,
  source: "detected",
  editedAt: null,
  reviewState: "detected",
  side: "ours",
  period: null,
  receiverTrackId: null,
  endXM: null,
  endYM: null,
  lengthM: null,
  direction: null,
  outcome: null,
  setPiece: null,
  pressers: null,
  detailConfidence: null,
  ...over,
});

describe("confidenceBand", () => {
  it("reads high, medium, low and none against the match's own floor", () => {
    assert.equal(confidenceBand(0.91, 0.7), "high");
    assert.equal(confidenceBand(0.78, 0.7), "medium");
    assert.equal(confidenceBand(0.64, 0.7), "low");
    assert.equal(confidenceBand(null, 0.7), "none");
  });
  it("never calls a number high below a stricter floor", () => {
    assert.equal(confidenceBand(0.86, 0.9), "low");
    assert.equal(confidenceBand(0.9, 0.9), "high");
  });
});

describe("overviewTimeline", () => {
  it("groups our events in five-minute windows and the span follows the video", () => {
    const t = overviewTimeline(
      [
        ev({ id: "a", tMs: 1000 }),
        ev({ id: "b", kind: "sprint", tMs: OVERVIEW_BUCKET_MS - 1, confidence: 0.3 }),
        ev({ id: "c", kind: "possession", tMs: OVERVIEW_BUCKET_MS }),
        ev({ id: "d", kind: "shot", tMs: OVERVIEW_BUCKET_MS + 5 }),
      ],
      900,
      0.7,
    );
    assert.equal(t.buckets.length, 3);
    assert.deepEqual(
      t.buckets.map((b) => b.total),
      [2, 1, 0],
    );
    assert.equal(t.buckets[1]?.shots, 1);
    assert.equal(t.buckets[0]?.band, "low");
    assert.equal(t.buckets[2]?.band, "none");
    assert.equal(t.busiest?.index, 0);
    assert.equal(t.events, 3);
  });
  it("leaves the opponent's events out and still draws one window with nothing", () => {
    const t = overviewTimeline([ev({ side: "theirs" })], null, 0.7);
    assert.equal(t.buckets.length, 1);
    assert.equal(t.busiest, null);
    assert.equal(t.maxTotal, 1);
  });
});

const metric = (value: number) => ({
  metric: "involvements",
  value,
  confidence: 0.8,
  confident: true,
});
const id = (trackId: string, value: number | null, over = {}) => ({
  trackId,
  teamSide: "home" as const,
  role: "player" as const,
  shirtNumber: Number(trackId.slice(1)),
  numberConfidence: 0.9,
  avgXM: 0,
  avgYM: 0,
  ours: true,
  athleteId: null,
  athleteName: null,
  suggestedAthleteId: null,
  suggestedName: null,
  confirmed: false,
  metrics: value === null ? [] : [metric(value)],
  heatmap: null,
  ...over,
});

describe("involvementRanking", () => {
  const data = (identities: unknown[], playerStats = true) =>
    ({ identities, playerStats }) as unknown as Pick<VideoIdentities, "identities" | "playerStats">;
  it("ranks our players, skips referees and the other side, and sizes bars against the top", () => {
    const r = involvementRanking(
      data([
        id("t2", 19),
        id("t3", 38),
        id("t4", 31, { role: "referee" }),
        id("t5", 40, { ours: false }),
        id("t6", null),
      ]),
    );
    assert.deepEqual(
      r.rows.map((x) => x.trackId),
      ["t3", "t2"],
    );
    assert.equal(r.rows[0]?.share, 1);
    assert.equal(r.rows[1]?.share, 0.5);
    assert.equal(r.total, 2);
  });
  it("shows nothing while the player stats flag is off", () => {
    assert.deepEqual(involvementRanking(data([id("t2", 19)], false)).rows, []);
  });
});

describe("confirmedGoals", () => {
  const tracks = [{ trackId: "t1", shirtNumber: 7, name: "Zayd" }];
  it("lists only goals a coach confirmed, in order, with a name only from the server's tracks", () => {
    const g = confirmedGoals(
      [
        ev({
          id: "g2",
          kind: "goal",
          tMs: 2000,
          side: "theirs",
          trackId: null,
          reviewState: "confirmed",
        }),
        ev({ id: "g1", kind: "goal", tMs: 1000, reviewState: "confirmed" }),
        ev({ id: "g3", kind: "goal", tMs: 3000, reviewState: "needs_review" }),
        ev({ id: "p", kind: "pass", reviewState: "confirmed" }),
      ],
      tracks,
    );
    assert.deepEqual(
      g.map((x) => [x.id, x.side, x.name, x.shirtNumber]),
      [
        ["g1", "ours", "Zayd", 7],
        ["g2", "theirs", null, null],
      ],
    );
  });
});
