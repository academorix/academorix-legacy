import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  BANNER_HEIGHT,
  bannerHeight,
  bannerParts,
  canPlayClip,
  MAX_CLIP_SECONDS,
  picturesShown,
} from "../model.ts";

describe("settings banner model", () => {
  it("is 168 px on a computer and 120 px on a phone", () => {
    assert.equal(bannerHeight(false), BANNER_HEIGHT.desktop);
    assert.equal(bannerHeight(true), 120);
  });
  it("folds when pictures are off or row height is Dense", () => {
    assert.equal(picturesShown(undefined, "comfortable"), true);
    assert.equal(picturesShown("off", "compact"), false);
    assert.equal(picturesShown("on", "dense"), false);
  });
  it("offers play only for a captioned clip of 30 s or less, never under Less motion", () => {
    const clip = { src: "a.mp4", durationSeconds: MAX_CLIP_SECONDS, captions: "a.vtt" };
    assert.equal(canPlayClip(clip, false), true);
    assert.equal(canPlayClip(clip, true), false);
    assert.equal(canPlayClip({ ...clip, durationSeconds: 31 }, false), false);
    assert.equal(canPlayClip({ ...clip, captions: undefined }, false), false);
    assert.equal(canPlayClip(undefined, false), false);
  });
  it("keeps only the foot row when folded", () => {
    assert.deepEqual(bannerParts({ hasComposition: true, hasFoot: true, pictures: false }), {
      picture: false,
      foot: true,
    });
    assert.deepEqual(bannerParts({ hasComposition: true, hasFoot: false, pictures: false }), {
      picture: false,
      foot: false,
    });
  });
});
