import { describe, expect, it } from "vitest";

import {
  parseStoryStickers,
  STORY_STICKER_MAX,
  stickersWire,
} from "../functions/stickers.function";

describe("story stickers (ACA-699)", () => {
  it("accepts coded stickers on a story and normalises their place", () => {
    const r = parseStoryStickers("story", [
      { kind: "emoji", emoji: "🔥", x: 0.2, y: 0.3 },
      { kind: "label", label: "match_day", x: 1.4, y: -1, rotation: 90, scale: 9 },
      { kind: "score", ours: 3, theirs: 1, x: 0.5, y: 0.5, rotation: -10, scale: 1.25 },
    ]);
    expect(r).toEqual({
      stickers: [
        {
          kind: "emoji",
          emoji: "🔥",
          label: null,
          ours: null,
          theirs: null,
          x: 0.2,
          y: 0.3,
          rotation: 0,
          scale: 1,
        },
        {
          kind: "label",
          emoji: null,
          label: "match_day",
          ours: null,
          theirs: null,
          x: 1,
          y: 0,
          rotation: 45,
          scale: 2,
        },
        {
          kind: "score",
          emoji: null,
          label: null,
          ours: 3,
          theirs: 1,
          x: 0.5,
          y: 0.5,
          rotation: -10,
          scale: 1.25,
        },
      ],
    });
  });

  it("answers an empty list when none are sent, on a post or a story", () => {
    expect(parseStoryStickers("post", undefined)).toEqual({ stickers: [] });
    expect(parseStoryStickers("story", [])).toEqual({ stickers: [] });
  });

  it("refuses stickers on a post", () => {
    expect(parseStoryStickers("post", [{ kind: "emoji", emoji: "🔥", x: 0, y: 0 }])).toEqual({
      error: "Only a story can have stickers",
    });
  });

  it("refuses free text, unknown kinds and words off the lists", () => {
    for (const s of [
      { kind: "text", label: "Call 0501234567", x: 0, y: 0 },
      { kind: "emoji", emoji: "💩", x: 0, y: 0 },
      { kind: "label", label: "Sara scored", x: 0, y: 0 },
    ])
      expect(parseStoryStickers("story", [s])).toEqual({ error: "That sticker isn't available" });
  });

  it("refuses a score that isn't two whole numbers in range", () => {
    for (const [ours, theirs] of [
      [1.5, 0],
      [-1, 2],
      [1000, 0],
      [2, null],
    ])
      expect(
        "error" in parseStoryStickers("story", [{ kind: "score", ours, theirs, x: 0, y: 0 }]),
      ).toBe(true);
  });

  it("refuses more than the limit and a sticker without a place", () => {
    const many = Array.from({ length: STORY_STICKER_MAX + 1 }, () => ({
      kind: "emoji",
      emoji: "⭐",
      x: 0.5,
      y: 0.5,
    }));
    expect("error" in parseStoryStickers("story", many)).toBe(true);
    expect(
      parseStoryStickers("story", [{ kind: "emoji", emoji: "⭐", x: Number.NaN, y: 0.5 }]),
    ).toEqual({ error: "Place the sticker on the story" });
  });

  it("sends only well-formed stored stickers", () => {
    expect(stickersWire(null)).toEqual([]);
    expect(
      stickersWire([
        {
          kind: "emoji",
          emoji: "🔥",
          label: null,
          ours: null,
          theirs: null,
          x: 0.1,
          y: 0.1,
          rotation: 0,
          scale: 1,
        },
      ]),
    ).toHaveLength(1);
  });
});
