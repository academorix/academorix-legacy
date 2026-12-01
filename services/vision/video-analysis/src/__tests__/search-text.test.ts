// Academorix file contract:
// Purpose: proves the texts the Vision search indexes (ADR 0080 decision 6): an event's text names no one (kind, set piece, outcome, direction, period, side), a coach's tag and note are kept as typed and cut to length, and an event's cited window starts before it.
// Boundary: pure.
// Runtime: vitest
// Governing contract: apps/academorix/docs/src/internal/adr/0080-vision-data-platform.md

import { describe, expect, it } from "vitest";

import {
  eventSearchText,
  eventWindow,
  markSearchText,
  MAX_BODY_CHARS,
  playlistItemSearchText,
  playlistSearchText,
} from "../modules/video_analysis/functions/search-text";

describe("search texts", () => {
  it("an event is described by what happened, never by who", () => {
    expect(
      eventSearchText({
        kind: "set_piece",
        setPiece: "free_kick",
        outcome: "shot",
        direction: null,
        side: "ours",
        period: 2,
        byCoach: false,
      }),
    ).toBe("set piece · free kick · shot · period 2 · our side");
    expect(
      eventSearchText({
        kind: "pass",
        setPiece: null,
        outcome: "complete",
        direction: "forward",
        side: "theirs",
        period: null,
        byCoach: true,
      }),
    ).toBe("pass · complete · forward · their side · coach");
    expect(
      eventSearchText({
        kind: "possession",
        setPiece: null,
        outcome: null,
        direction: null,
        side: null,
        period: null,
        byCoach: false,
      }),
    ).toBe("possession change");
  });

  it("a tagged moment, a playlist and an item keep the coach's words, cut to the entry's length", () => {
    expect(markSearchText({ name: null, presetKey: "pressing_trigger" }, "great overlap run")).toBe(
      "pressing trigger · great overlap run",
    );
    expect(markSearchText({ name: "Line breaks", presetKey: null }, null)).toBe("Line breaks");
    expect(playlistSearchText("Second half press", "for Tuesday")).toBe(
      "Second half press · for Tuesday",
    );
    expect(playlistItemSearchText("Set pieces", "watch the near post")).toBe(
      "Set pieces · watch the near post",
    );
    expect(markSearchText({ name: "x", presetKey: null }, "y".repeat(900)).length).toBe(
      MAX_BODY_CHARS,
    );
  });

  it("an event's cited window starts 4 s before it and lasts 12 s, never before the video", () => {
    expect(eventWindow(20_300)).toEqual({ tMs: 16_300, durationMs: 12_000 });
    expect(eventWindow(1000)).toEqual({ tMs: 0, durationMs: 12_000 });
  });
});
