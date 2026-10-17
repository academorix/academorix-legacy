// Figentra file contract — Purpose: unit tests for scripts/words.mjs. Scope: apps/reels. Owner: test-engineer. Secrets: forbidden
import assert from "node:assert/strict";
import { test } from "node:test";
import { marksToWords, silencesToWords } from "../words.mjs";

test("marksToWords keeps punctuation and multi-byte Arabic, caps the end at the next word", () => {
  const text = "الحين ملف، Hi.";
  const b = (s) => Buffer.byteLength(s, "utf8");
  const marks = [
    { time: 0, start: 0, end: b("الحين"), value: "الحين" },
    { time: 300, start: b("الحين "), end: b("الحين ملف"), value: "ملف" },
    { time: 2000, start: b("الحين ملف، "), end: b(text) - 1, value: "Hi" },
  ];
  assert.deepEqual(marksToWords(marks, text), [
    { text: "الحين", startMs: 0, endMs: 300 },
    { text: "ملف،", startMs: 300, endMs: 300 + 120 + 70 * 4 },
    { text: "Hi.", startMs: 2000, endMs: 2000 + 120 + 70 * 3 },
  ]);
});

test("silencesToWords trims edge silence and breaks sentences at the longest pauses", () => {
  const silences = [
    { startMs: 0, endMs: 100 },
    { startMs: 400, endMs: 500 }, // comma pause, shorter: not a break
    { startMs: 1000, endMs: 1500 },
    { startMs: 2000, endMs: 2200 },
  ];
  assert.deepEqual(silencesToWords(silences, 2200, "Ab, cd. Ef?"), [
    { text: "Ab,", startMs: 100, endMs: 550 },
    { text: "cd.", startMs: 550, endMs: 1000 },
    { text: "Ef?", startMs: 1500, endMs: 2000 },
  ]);
  const spread = silencesToWords([], 900, "Ab cd. Ef?");
  assert.equal(spread[0].startMs, 0);
  assert.equal(spread.at(-1).endMs, 900);
  assert.throws(() => silencesToWords([{ startMs: 0, endMs: 900 }], 900, "x"));
});
