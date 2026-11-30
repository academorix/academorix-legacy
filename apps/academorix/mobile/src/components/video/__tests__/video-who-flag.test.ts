// Academorix file contract:
// Purpose: pins that the who-wears sheet asks the server nothing while video analysis is off (its reads wait for the flag, like the sibling screens).
// Boundary: a source check over the route file; no rendering.
// Runtime: vitest
// Governing contract: apps/academorix/docs/src/internal/adr/0041-video-analysis-pipeline.md

import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

const source = readFileSync(
  join(__dirname, "..", "..", "..", "src", "app", "match", "[fixtureId]", "video-who.tsx"),
  "utf8",
);

describe("the who-wears sheet and the video flag", () => {
  it("reads the flag before anything else and passes it to both reads", () => {
    const flag = source.indexOf('useFlag("video.analysis")');
    const identities = source.indexOf("useMatchIdentities(");
    const match = source.indexOf("useVideoMatch(");
    expect(flag).toBeGreaterThan(-1);
    expect(flag).toBeLessThan(identities);
    expect(flag).toBeLessThan(match);
    expect(source).toMatch(/useMatchIdentities\([^)]*,\s*on\)/);
    expect(source).toMatch(/useVideoMatch\(\s*on\s*\?/);
  });
});
