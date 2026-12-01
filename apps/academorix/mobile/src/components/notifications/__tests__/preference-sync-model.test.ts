import { describe, expect, it } from "vitest";

import { preferenceNeedsSync } from "../preference-sync-model";

describe("preferenceNeedsSync", () => {
  it("does nothing while the saved value is the one already seen", () => {
    const saved = { matrix: {} };
    expect(preferenceNeedsSync(saved, saved)).toBe(false);
  });
  it("replaces the working copy when the saved value is a new object", () => {
    expect(preferenceNeedsSync({ matrix: {} }, { matrix: {} })).toBe(true);
  });
});
