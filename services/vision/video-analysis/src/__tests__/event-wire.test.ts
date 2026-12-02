import { describe, expect, it } from "vitest";

import { eventWire, type StoredEvent } from "../modules/video_analysis/functions/event-wire";

/*
 * One stored event on the wire (ACA-2829): its review state, its side as ours / theirs, a pass's
 * derived length, and the match data hidden again while the flag is off. No database.
 */

const base: StoredEvent = {
  id: "vme_1",
  kind: "pass",
  tMs: 1000,
  trackId: "t2",
  xM: 20,
  yM: 10,
  confidence: 0.75,
  source: "detected",
  editedAt: null,
  side: "home",
  period: 1,
  receiverTrackId: "t3",
  endXM: 23,
  endYM: 14,
  direction: "forward",
  outcome: "complete",
  setPiece: null,
  pressers: null,
  detailConfidence: 0.7,
};

describe("eventWire", () => {
  it("reads a pass with its side as ours (we are home), derived length and review state", () => {
    const w = eventWire(base, "home", true);
    expect(w).toMatchObject({
      side: "ours",
      period: 1,
      receiverTrackId: "t3",
      endXM: 23,
      endYM: 14,
      lengthM: 5,
      direction: "forward",
      outcome: "complete",
      detailConfidence: 0.7,
      reviewState: "detected",
    });
    expect(eventWire(base, "away", true).side).toBe("theirs");
  });

  it("a detail below the family floor, or a guess, needs a coach's check; a coach's own is confirmed", () => {
    expect(eventWire({ ...base, detailConfidence: 0.5 }, "home", true).reviewState).toBe(
      "needs_review",
    );
    expect(
      eventWire({ ...base, kind: "press", receiverTrackId: null, pressers: 2 }, "home", true)
        .reviewState,
    ).toBe("needs_review");
    expect(
      eventWire({ ...base, kind: "set_piece", setPiece: "corner" }, "home", true).setPiece,
    ).toBe("corner");
    expect(
      eventWire(
        {
          ...base,
          source: "coach_corrected",
          confidence: 1,
          editedAt: new Date("2026-11-29T10:00:00Z"),
        },
        "home",
        true,
      ),
    ).toMatchObject({ reviewState: "confirmed", editedAt: "2026-11-29T10:00:00.000Z" });
  });

  it("with the flag off the match data is hidden and the review state counts the event alone", () => {
    const w = eventWire({ ...base, detailConfidence: 0.1 }, "home", false);
    expect(w).toMatchObject({
      side: null,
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
      reviewState: "detected",
    });
  });

  it("an event with no match data has nulls, and an unknown side or direction word reads as none", () => {
    const old: StoredEvent = {
      id: "vme_2",
      kind: "sprint",
      tMs: 5,
      trackId: null,
      xM: null,
      yM: null,
      confidence: 0.8,
      source: "detected",
    };
    expect(eventWire(old, "home", true)).toMatchObject({
      side: null,
      lengthM: null,
      direction: null,
      setPiece: null,
    });
    expect(
      eventWire({ ...base, direction: "sideways", setPiece: "offside" }, "home", true),
    ).toMatchObject({
      direction: null,
      setPiece: null,
    });
  });

  it("carries no athlete id and no name, whatever the event had", () => {
    expect(JSON.stringify(eventWire(base, "home", true))).not.toMatch(/athlete|name/i);
  });
});
