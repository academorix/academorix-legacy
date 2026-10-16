// Figentra file contract — Purpose: unit tests for scripts/paths.mjs. Scope: apps/reels. Owner: test-engineer. Secrets: forbidden
import assert from "node:assert/strict";
import { test } from "node:test";
import { matcher, outputPath } from "../paths.mjs";

test("outputPath maps id + size to out/<lang>/<format>/<name>.<ext>", () => {
  assert.equal(
    outputPath("/r", {
      id: "FeatureReel-f01-one-system-en",
      width: 1080,
      height: 1920,
      durationInFrames: 690,
    }),
    "/r/out/en/9x16/FeatureReel-f01-one-system.mp4",
  );
  assert.equal(
    outputPath("/r", {
      id: "FeatureCarousel-f03-coach-app-ar-2",
      width: 1080,
      height: 1350,
      durationInFrames: 1,
    }),
    "/r/out/ar/4x5/FeatureCarousel-f03-coach-app-2.png",
  );
  assert.equal(
    outputPath("/r", {
      id: "LaunchFilm-16x9-ar",
      width: 1920,
      height: 1080,
      durationInFrames: 1800,
    }),
    "/r/out/ar/16x9/LaunchFilm-16x9.mp4",
  );
  assert.throws(() =>
    outputPath("/r", { id: "Nope", width: 1080, height: 1920, durationInFrames: 2 }),
  );
  assert.throws(() => outputPath("/r", { id: "X-en", width: 10, height: 10, durationInFrames: 2 }));
});

test("matcher selects the right compositions", () => {
  const ids = [
    "FeatureReel-f01-one-system-en",
    "FeatureReel-f01-one-system-ar",
    "FeatureCarousel-f01-one-system-en-1",
    "FeatureCarousel-f01-one-system-en-5",
    "Countdown-7-en",
    "Countdown-3-ar",
    "Teaser-en",
  ];
  const pick = (comp, ...rest) => ids.filter((id) => matcher(comp, rest).test(id));
  assert.deepEqual(pick("FeatureReel", "f01-one-system", "en"), ["FeatureReel-f01-one-system-en"]);
  assert.deepEqual(pick("FeatureCarousel", "f01-one-system", "en"), [
    "FeatureCarousel-f01-one-system-en-1",
    "FeatureCarousel-f01-one-system-en-5",
  ]);
  assert.deepEqual(pick("Countdown", "en"), ["Countdown-7-en"]);
  assert.deepEqual(pick("Teaser", "en"), ["Teaser-en"]);
});
