// Figentra file contract — Purpose: unit tests for scripts/words.mjs. Scope: apps/reels. Owner: test-engineer. Secrets: forbidden
import assert from "node:assert/strict";
import { test } from "node:test";
import { alignmentToWords } from "../words.mjs";

test("alignmentToWords groups characters into timed words", () => {
  const chars = [..."Hi, you  ok"];
  const s = chars.map((_, i) => i * 0.1);
  const e = chars.map((_, i) => i * 0.1 + 0.08);
  assert.deepEqual(
    alignmentToWords({
      characters: chars,
      character_start_times_seconds: s,
      character_end_times_seconds: e,
    }),
    [
      { text: "Hi,", startMs: 0, endMs: 280 },
      { text: "you", startMs: 400, endMs: 680 },
      { text: "ok", startMs: 900, endMs: 1080 },
    ],
  );
  assert.throws(() =>
    alignmentToWords({
      characters: ["a"],
      character_start_times_seconds: [],
      character_end_times_seconds: [0],
    }),
  );
});
