// Academorix file contract:
// Purpose: pins the jump channel between an answer and the match page's player.
// Boundary: pure in-memory functions.
// Runtime: node --test
// Governing contract: apps/academorix/help/src/internal/adr/0041-video-analysis-pipeline.md

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { hasVideoPlayer, registerVideoPlayer, seekVideo } from "../video-seek.function.ts";

describe("video seek channel", () => {
  it("offers a jump only while a player is registered", () => {
    assert.equal(hasVideoPlayer(), false);
    const off = registerVideoPlayer(() => undefined);
    assert.equal(hasVideoPlayer(), true);
    off();
    assert.equal(hasVideoPlayer(), false);
  });
  it("a jump reaches every registered player with the time, and none after it is gone", () => {
    const got: number[] = [];
    const off = registerVideoPlayer((t) => got.push(t));
    const off2 = registerVideoPlayer((t) => got.push(t * 2));
    seekVideo(754_000);
    assert.deepEqual(got, [754_000, 1_508_000]);
    off();
    off2();
    seekVideo(1);
    assert.equal(got.length, 2);
  });
});
