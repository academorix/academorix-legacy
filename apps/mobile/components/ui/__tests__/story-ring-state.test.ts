import { describe, expect, it } from "vitest";

import {
  ringSpec,
  STORY_FACE,
  STORY_OUTER,
  STORY_RING_SPACE,
  type StoryRingState,
} from "../story-ring-state";

const STATES: StoryRingState[] = ["unseen", "seen", "live", "own"];

describe("ringSpec", () => {
  it("keeps every state the same width around the 64 face", () => {
    expect(STORY_OUTER).toBe(STORY_FACE + 2 * STORY_RING_SPACE);
    for (const s of STATES) {
      const spec = ringSpec(s);
      expect(spec.ringWidth + spec.gap).toBe(STORY_RING_SPACE);
    }
  });

  it("unseen is thicker than seen", () => {
    expect(ringSpec("unseen").ringWidth).toBeGreaterThan(ringSpec("seen").ringWidth);
  });

  it("no two states differ by colour alone", () => {
    const shape = (s: StoryRingState) => JSON.stringify(ringSpec(s));
    expect(new Set(STATES.map(shape)).size).toBe(STATES.length);
  });

  it("live carries a tag, own carries a plus and is dashed", () => {
    expect(ringSpec("live").mark).toBe("live");
    expect(ringSpec("own")).toMatchObject({ mark: "add", dashed: true });
    expect(ringSpec("unseen").mark).toBeNull();
  });
});
