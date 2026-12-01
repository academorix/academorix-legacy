import { readFileSync } from "node:fs";

import { type VideoEventV1, type VideoPeriodV1 } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import {
  eventDetailReason,
  eventExtras,
  keptPeriodMetrics,
  matchDataSpecFor,
  periodMarksReason,
  storedPeriods,
} from "../modules/video_analysis/functions/match-data-rules";

/*
 * The pure rules of the match data (ACA-2829): what a job spec asks the worker for, what an ingested
 * event keeps (an opponent stays anonymous, only our side's tracks keep a receiver or numbers), and
 * what a coach's edit may say. No database, no Encore.
 */

const OURS = new Set(["t2", "t3", "t4"]);

const pass = (over: Partial<VideoEventV1> = {}): VideoEventV1 => ({
  kind: "pass",
  tMs: 1000,
  trackId: "t2",
  xM: 20,
  yM: 10,
  confidence: 0.75,
  side: "home",
  period: 1,
  receiverTrackId: "t3",
  endXM: 30,
  endYM: 12,
  direction: "forward",
  outcome: "complete",
  detailConfidence: 0.7,
  ...over,
});

describe("the job spec's match-data block", () => {
  it("football asks for its six set pieces, its pressing rule and its usual two periods", () => {
    const spec = matchDataSpecFor("football", []);
    expect(spec.periods).toBeNull();
    expect(spec.expectedPeriods).toBe(2);
    expect(spec.setPieces).toEqual([
      "corner",
      "free_kick",
      "throw_in",
      "penalty",
      "goal_kick",
      "kick_off",
    ]);
    expect(spec.setPieceGeometry).toEqual({
      penaltyMarkM: 11,
      goalAreaDepthM: 5.5,
      goalAreaHalfWidthM: 9.16,
    });
    expect(spec.press).toEqual({ radiusM: 5, minS: 1.5, minPressers: 2 });
  });

  it("a sport with no rules asks for no set piece and no press; its periods are its own", () => {
    for (const key of ["basketball", "handball", "swimming", "generic", null]) {
      const spec = matchDataSpecFor(key, []);
      expect(spec.setPieces).toEqual([]);
      expect(spec.setPieceGeometry).toBeUndefined();
      expect(spec.press).toBeUndefined();
    }
    expect(matchDataSpecFor("basketball", []).expectedPeriods).toBe(4);
    expect(matchDataSpecFor("swimming", []).expectedPeriods).toBe(2);
  });

  it("a coach's marks go to the worker as numbers in order, and nothing else of the match does", () => {
    const spec = matchDataSpecFor("football", [
      { startMs: 0, endMs: 2_700_000 },
      { startMs: 3_600_000, endMs: 6_300_000 },
    ]);
    expect(spec.periods).toEqual([
      { startMs: 0, endMs: 2_700_000 },
      { startMs: 3_600_000, endMs: 6_300_000 },
    ]);
    expect(JSON.stringify(spec)).not.toMatch(/athlete|name|url|face/i);
  });
});

describe("the spec the worker reads", () => {
  it("football's spec is the file the worker's own test validates (the two sides cannot drift)", () => {
    const shared: unknown = JSON.parse(
      readFileSync(
        new URL(
          "../../../../../workers/vision/video-analysis/src/worker/__tests__/match-data-spec-football.json",
          import.meta.url,
        ),
        "utf8",
      ),
    );
    expect(matchDataSpecFor("football", [])).toEqual(shared);
  });
});

describe("what an ingested event keeps", () => {
  it("nothing while the flag is off", () => {
    expect(eventExtras(pass(), OURS, false)).toEqual({
      side: null,
      period: null,
      receiverTrackId: null,
      endXM: null,
      endYM: null,
      direction: null,
      outcome: null,
      setPiece: null,
      pressers: null,
      detailConfidence: null,
    });
  });

  it("a pass between two of our tracks keeps its receiver, end point, direction and outcome", () => {
    expect(eventExtras(pass(), OURS, true)).toMatchObject({
      side: "home",
      period: 1,
      receiverTrackId: "t3",
      endXM: 30,
      endYM: 12,
      direction: "forward",
      outcome: "complete",
      detailConfidence: 0.7,
    });
  });

  it("an opponent's pass keeps no receiver (no track of theirs is ever named); its end point and side stay", () => {
    const theirs = pass({ trackId: "t8", receiverTrackId: "t9", side: "away" });
    const kept = eventExtras(theirs, OURS, true);
    expect(kept.receiverTrackId).toBeNull();
    expect(kept.side).toBe("away");
    expect(kept.endXM).toBe(30);
  });

  it("a receiver that is not one of ours, or a pass by nobody we know, keeps no receiver", () => {
    expect(eventExtras(pass({ receiverTrackId: "t9" }), OURS, true).receiverTrackId).toBeNull();
    expect(eventExtras(pass({ trackId: null }), OURS, true).receiverTrackId).toBeNull();
  });

  it("a press and a set piece are stored below the family floor, and their detail never above the event", () => {
    const press = eventExtras(
      {
        kind: "press",
        tMs: 5,
        trackId: "t2",
        xM: 1,
        yM: 1,
        confidence: 0.9,
        side: "home",
        pressers: 3,
        detailConfidence: 0.85,
      },
      OURS,
      true,
    );
    expect(press.pressers).toBe(3);
    expect(press.detailConfidence).toBe(0.6);
    const setPiece = eventExtras(
      {
        kind: "set_piece",
        tMs: 5,
        trackId: "t2",
        xM: 0,
        yM: 0,
        confidence: 0.5,
        side: "home",
        setPiece: "corner",
        outcome: "shot",
        detailConfidence: 0.5,
      },
      OURS,
      true,
    );
    expect(setPiece).toMatchObject({ setPiece: "corner", outcome: "shot", detailConfidence: 0.5 });
  });

  it("an event with no match data keeps nulls (an older result on a new academy)", () => {
    const e: VideoEventV1 = {
      kind: "sprint",
      tMs: 5,
      trackId: "t2",
      xM: 1,
      yM: 1,
      confidence: 0.8,
    };
    expect(eventExtras(e, OURS, true)).toMatchObject({
      side: null,
      period: null,
      receiverTrackId: null,
      detailConfidence: null,
    });
  });
});

describe("periods and the numbers per period", () => {
  const periods: VideoPeriodV1[] = [
    { index: 1, startMs: 0, endMs: 290_000, source: "spec", confidence: 1 },
    { index: 2, startMs: 310_000, endMs: 600_000, source: "detected", confidence: 0.6 },
  ];

  it("a told mark is the coach's, a found break stays detected, and nothing is stored with the flag off", () => {
    expect(storedPeriods(periods, true)).toEqual([
      { idx: 1, startMs: 0, endMs: 290_000, source: "coach", confidence: 1 },
      { idx: 2, startMs: 310_000, endMs: 600_000, source: "detected", confidence: 0.6 },
    ]);
    expect(storedPeriods(periods, false)).toEqual([]);
    expect(storedPeriods(undefined, true)).toEqual([]);
  });

  it("only our side's tracks keep a number per period (an opponent or a referee keeps none)", () => {
    const rows = [
      { trackId: "t2", period: 0, metric: "distance_m" as const, value: 900, confidence: 0.9 },
      { trackId: "t8", period: 0, metric: "distance_m" as const, value: 800, confidence: 0.9 },
      {
        trackId: "t13",
        period: 1,
        metric: "minutes_on_pitch" as const,
        value: 40,
        confidence: 0.9,
      },
    ];
    expect(keptPeriodMetrics({ periodMetrics: rows }, OURS, true).map((r) => r.trackId)).toEqual([
      "t2",
    ]);
    expect(keptPeriodMetrics({ periodMetrics: rows }, OURS, false)).toEqual([]);
    expect(keptPeriodMetrics({}, OURS, true)).toEqual([]);
  });
});

describe("a coach's edit of an event's match data", () => {
  it("a set piece names its type, and only a set piece has one", () => {
    expect(eventDetailReason("set_piece", {})).toMatch(/names its type/);
    expect(eventDetailReason("set_piece", { setPiece: "corner" })).toBeNull();
    expect(eventDetailReason("set_piece", { setPiece: "offside" })).toMatch(/must be one of/);
    expect(eventDetailReason("pass", { setPiece: "corner" })).toMatch(/Only a set piece/);
  });

  it("an outcome fits its kind", () => {
    expect(eventDetailReason("pass", { outcome: "complete" })).toBeNull();
    expect(eventDetailReason("pass", { outcome: "lost" })).toMatch(/complete or incomplete/);
    expect(eventDetailReason("set_piece", { setPiece: "corner", outcome: "complete" })).toMatch(
      /retained, lost or shot/,
    );
    expect(eventDetailReason("set_piece", { setPiece: "corner", outcome: "lost" })).toBeNull();
    expect(eventDetailReason("shot", { outcome: "complete" })).toMatch(
      /Only a pass or a set piece/,
    );
    expect(eventDetailReason("pass", { outcome: "maybe" })).toMatch(/must be one of/);
  });

  it("only a pass has a receiver and an incomplete one has none", () => {
    expect(eventDetailReason("pass", { receiverTrackId: "t3", outcome: "complete" })).toBeNull();
    expect(eventDetailReason("pass", { receiverTrackId: "t3", outcome: "incomplete" })).toMatch(
      /no receiver/,
    );
    expect(eventDetailReason("shot", { receiverTrackId: "t3" })).toMatch(
      /Only a pass has a receiver/,
    );
    expect(eventDetailReason("pass", { receiverTrackId: 3 })).toMatch(/text or null/);
    expect(eventDetailReason("sprint", {})).toBeNull();
  });
});

describe("a coach's period marks", () => {
  it("are a list of whole-millisecond spans in order inside the video", () => {
    expect(periodMarksReason([{ startMs: 0, endMs: 100_000 }], 600)).toBeNull();
    expect(periodMarksReason("nope", 600)).toMatch(/must be a list/);
    expect(periodMarksReason([{ startMs: "0", endMs: 5 }], 600)).toMatch(/startMs and endMs/);
    expect(periodMarksReason([null], 600)).toMatch(/startMs and endMs/);
    expect(periodMarksReason([], 600)).toMatch(/at least one/);
    expect(periodMarksReason([{ startMs: 0, endMs: 700_000 }], 600)).toMatch(/past the end/);
    expect(
      periodMarksReason(
        [
          { startMs: 10, endMs: 50 },
          { startMs: 40, endMs: 90 },
        ],
        600,
      ),
    ).toMatch(/order/);
  });
});
