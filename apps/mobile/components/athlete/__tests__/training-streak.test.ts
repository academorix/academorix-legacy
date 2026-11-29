import { describe, expect, it } from "vitest";

import { streakTone } from "../training-streak-model";

describe("streakTone", () => {
  it("shows nothing before the first attended session", () => {
    expect(streakTone({ current: 0, best: 0 })).toBe("none");
  });
  it("shows a running streak", () => {
    expect(streakTone({ current: 3, best: 5 })).toBe("running");
  });
  it("shows a reset when the streak broke but a best stands", () => {
    expect(streakTone({ current: 0, best: 4 })).toBe("reset");
  });
});
