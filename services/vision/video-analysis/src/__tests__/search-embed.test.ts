// Academorix file contract:
// Purpose: proves the Vision search embeds text and only text (ADR 0080 decision 6): a data URI, a base64 blob, binary or control characters and anything that is not a string are refused; the vector is deterministic, normalised, 256 wide, and similar texts land near each other in any language.
// Boundary: pure (no database, no Encore, no model, no network).
// Runtime: vitest
// Governing contract: apps/academorix/docs/src/internal/adr/0080-vision-data-platform.md

import { describe, expect, it } from "vitest";

import {
  cosine,
  EMBEDDER,
  EMBEDDING_DIMENSIONS,
  embedText,
  textOnlyRefusal,
  vectorLiteral,
  words,
} from "../modules/video_analysis/functions/search-embed";

describe("text only, never an image, a frame or a face", () => {
  it("refuses anything that is not plain text", () => {
    const png = `data:image/png;base64,${"iVBORw0KGgo".repeat(20)}`;
    const blob = "A".repeat(200);
    const refused: unknown[] = [
      png,
      "DATA:image/jpeg;base64,/9j/4AAQ",
      "frame;base64,AAAA",
      blob,
      "pass\u0000complete",
      "\u001b[31mred",
      "",
      "   ",
      "x".repeat(2001),
      42,
      null,
      new Uint8Array([1, 2, 3]),
      { text: "pass" },
      [0.1, 0.2],
    ];
    for (const v of refused) expect(textOnlyRefusal(v)).not.toBeNull();
    expect(() => embedText(png)).toThrow("only text is embedded");
  });

  it("accepts plain text in any language, with tabs and new lines", () => {
    for (const t of [
      "pass · complete · forward",
      "تمريرة ناجحة",
      "Pressing trigger\tnote\nline two",
    ])
      expect(textOnlyRefusal(t)).toBeNull();
  });
});

describe("hash-256-v1", () => {
  it("is deterministic, 256 wide and normalised", () => {
    const a = embedText("corner · shot · period 2 · our side");
    expect(a).toHaveLength(EMBEDDING_DIMENSIONS);
    expect(embedText("corner · shot · period 2 · our side")).toEqual(a);
    expect(Math.abs(cosine(a, a) - 1)).toBeLessThan(1e-9);
    expect(EMBEDDER).toBe("hash-256-v1");
  });

  it("puts texts that share words and spellings nearer than unrelated ones", () => {
    const q = embedText("pressing");
    const near = embedText("press · period 1 · their side");
    const far = embedText("goal kick · retained");
    expect(cosine(q, near)).toBeGreaterThan(cosine(q, far));
    const ar = embedText("ضغط عالي");
    expect(cosine(ar, embedText("ضغط"))).toBeGreaterThan(cosine(ar, embedText("ركنية")));
  });

  it("a text with no word is the zero vector (the search asks for a word)", () => {
    expect(embedText("· · ·").every((x) => x === 0)).toBe(true);
    expect(words("Pass, COMPLETE!")).toEqual(["pass", "complete"]);
  });

  it("writes pgvector's text form and refuses a malformed vector", () => {
    const lit = vectorLiteral(embedText("sprint"));
    expect(lit.startsWith("[") && lit.endsWith("]")).toBe(true);
    expect(lit.split(",")).toHaveLength(EMBEDDING_DIMENSIONS);
    expect(() => vectorLiteral([1, 2, 3])).toThrow();
    expect(() => vectorLiteral(Array.from({ length: 256 }, () => Number.NaN))).toThrow();
  });
});
