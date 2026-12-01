import { describe, expect, it } from "vitest";

import {
  capabilityDef,
  CAPABILITIES,
} from "../modules/capabilities/functions/capabilities.function";
import { AGENT_TOOL_NAMES } from "../modules/agent/functions/names.function";

/*
 * video.match-summary (phase 5a): a capability of its own, about a fixture, whose numbers come
 * from the video-analysis read (the `video_match_stats` tool); the flag-off path and persona rules
 * are proven in video-summary-flag.test.ts (Encore).
 */
describe("video match summary capability", () => {
  it("is registered with a fixture subject and its own read tool", () => {
    expect(CAPABILITIES).toContain("video.match-summary");
    const def = capabilityDef("video.match-summary");
    expect(def.subject).toBe("fixture");
    expect(def.task).toMatch(/exactly as given/);
    expect(def.task).toMatch(/never estimate/);
    expect(AGENT_TOOL_NAMES).toContain("video_match_stats");
  });
});
