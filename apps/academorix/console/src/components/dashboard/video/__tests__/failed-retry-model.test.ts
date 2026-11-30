// Academorix file contract:
// Purpose: pins the failed-analysis screen's rules: footage words, the first or later failure, what it offers.
// Boundary: pure functions only.
// Runtime: node --test
// Governing contract: apps/academorix/docs/src/internal/adr/0041-video-analysis-pipeline.md

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { failedChoice, footageParts, MAX_RUNS } from "../failed-retry-model.ts";

describe("footageParts", () => {
  it("is whole hours and minutes, at least a minute, or nothing when unknown", () => {
    assert.deepEqual(footageParts(3720), { hours: 1, minutes: 2 });
    assert.deepEqual(footageParts(2880), { hours: 0, minutes: 48 });
    assert.deepEqual(footageParts(7200), { hours: 2, minutes: 0 });
    assert.deepEqual(footageParts(20), { hours: 0, minutes: 1 });
    assert.equal(footageParts(null), null);
    assert.equal(footageParts(0), null);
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
