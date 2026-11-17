// Academorix file contract:
// Purpose: pins the failed-analysis screen's rules: footage words, the first or later failure, what it offers.
// Boundary: pure functions only.
// Runtime: node --test
// Governing contract: docs/adr/0041-video-analysis-pipeline.md

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { failedChoice, footageWords, MAX_RUNS } from "./failed-retry-model.ts";

describe("footageWords", () => {
  it("says hours and minutes, or minutes, or nothing when unknown", () => {
    assert.equal(footageWords(3720), "1 h 02 min");
    assert.equal(footageWords(2880), "48 min");
    assert.equal(footageWords(7200), "2 h");
    assert.equal(footageWords(20), "1 min");
    assert.equal(footageWords(null), null);
    assert.equal(footageWords(0), null);
  });
});

describe("failedChoice", () => {
  it("the first failure with the video kept offers Try again", () => {
    assert.deepEqual(failedChoice(1, "stored"), {
      variant: "first",
      videoKept: true,
      canRetry: true,
      primary: "retry",
    });
  });
  it("the second failure says again and offers another video first, one more try still allowed", () => {
    assert.deepEqual(failedChoice(2, "stored"), {
      variant: "again",
      videoKept: true,
      canRetry: true,
      primary: "another",
    });
  });
  it("at the limit there is no more try", () => {
    const c = failedChoice(MAX_RUNS, "stored");
    assert.equal(c.canRetry, false);
    assert.equal(c.primary, "another");
  });
  it("without the video only another video is possible", () => {
    const c = failedChoice(1, "purged");
    assert.deepEqual([c.videoKept, c.canRetry, c.primary], [false, false, "another"]);
  });
});
