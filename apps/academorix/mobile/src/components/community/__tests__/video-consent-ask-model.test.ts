import { describe, expect, it } from "vitest";

import { communityVideoAskNeeded } from "../video-consent-ask-model";

// ACA-3163: the community video screen asks once per child; never where the academy has no
// community video, never a guardian who can't decide (R6), again only after a wording bump.
describe("communityVideoAskNeeded", () => {
  const view = (s: { at: string | null; askAgain?: boolean }, over = {}) => ({
    visibleKinds: ["photo", "video", "community_video"],
    canDecide: true,
    current: { community_video: s },
    ...over,
  });

  it("asks when the child has no community video answer", () => {
    expect(communityVideoAskNeeded(view({ at: null }))).toBe(true);
  });

  it("does not ask again once answered either way", () => {
    expect(communityVideoAskNeeded(view({ at: "2026-12-02T10:00:00.000Z" }))).toBe(false);
    expect(communityVideoAskNeeded(view({ at: "2026-12-02T10:00:00.000Z", askAgain: false }))).toBe(
      false,
    );
  });

  it("asks again after the wording changed (a yes to older words)", () => {
    expect(communityVideoAskNeeded(view({ at: "2026-12-02T10:00:00.000Z", askAgain: true }))).toBe(
      true,
    );
  });

  it("never asks where the academy has no community video, or a caller who can't decide", () => {
    expect(communityVideoAskNeeded(view({ at: null }, { visibleKinds: ["photo", "video"] }))).toBe(
      false,
    );
    expect(communityVideoAskNeeded(view({ at: null }, { canDecide: false }))).toBe(false);
  });

  it("a prior coaching video answer is not a community video answer", () => {
    expect(
      communityVideoAskNeeded({
        visibleKinds: ["video", "community_video"],
        current: { community_video: { at: null } },
      }),
    ).toBe(true);
  });
});
