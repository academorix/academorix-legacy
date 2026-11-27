import { describe, expect, it } from "vitest";

import {
  FEEDBACK_MAX_VISIBLE,
  FEEDBACK_MS,
  FEEDBACK_SETTING_KEYS,
  feedbackDuration,
  feedbackSettingsFrom,
  KEEP_LONGER_SCALE,
} from "./feedback";

describe("feedback rules shared by the web and the phone", () => {
  it("times: 4 s, 6 s, 8 s with an action, danger and loading stay", () => {
    expect(FEEDBACK_MS).toEqual({ success: 4000, info: 4000, warning: 6000, withAction: 8000 });
    expect(feedbackDuration("warning")).toBe(6000);
    expect(feedbackDuration("info", { hasAction: true })).toBe(8000);
    expect(feedbackDuration("danger")).toBe(0);
    expect(feedbackDuration("loading")).toBe(0);
  });

  it("three toasts on the web, two on the phone", () => {
    expect(FEEDBACK_MAX_VISIBLE).toEqual({ web: 3, phone: 2 });
  });
});

describe("feedbackSettingsFrom", () => {
  it("is the defaults with no entries", () => {
    expect(feedbackSettingsFrom(undefined)).toEqual({ ms: FEEDBACK_MS, scale: 1 });
    expect(feedbackSettingsFrom([])).toEqual({ ms: FEEDBACK_MS, scale: 1 });
  });

  it("takes Ops' platform times inside their bounds and the member's switch (only a true)", () => {
    const s = feedbackSettingsFrom([
      { key: FEEDBACK_SETTING_KEYS.success, value: 5000 },
      { key: FEEDBACK_SETTING_KEYS.warning, value: 15000 },
      { key: FEEDBACK_SETTING_KEYS.withAction, value: 4000 },
      { key: FEEDBACK_SETTING_KEYS.keepLonger, value: true },
    ]);
    expect(s.ms).toEqual({ success: 5000, info: 4000, warning: 15000, withAction: 4000 });
    expect(s.scale).toBe(KEEP_LONGER_SCALE);
    expect(
      feedbackSettingsFrom([{ key: FEEDBACK_SETTING_KEYS.keepLonger, value: "true" }]).scale,
    ).toBe(1);
  });

  it("a bad row is the default for that kind: out of bounds, not an integer, a string", () => {
    const s = feedbackSettingsFrom([
      { key: FEEDBACK_SETTING_KEYS.success, value: 100 },
      { key: FEEDBACK_SETTING_KEYS.info, value: 99999 },
      { key: FEEDBACK_SETTING_KEYS.warning, value: 6000.5 },
      { key: FEEDBACK_SETTING_KEYS.withAction, value: "8000" },
    ]);
    expect(s.ms).toEqual(FEEDBACK_MS);
  });

  it("the times feed feedbackDuration, the switch multiplies, danger still stays", () => {
    const { ms, scale } = feedbackSettingsFrom([
      { key: FEEDBACK_SETTING_KEYS.success, value: 3000 },
      { key: FEEDBACK_SETTING_KEYS.keepLonger, value: true },
    ]);
    expect(feedbackDuration("success", { ms, scale })).toBe(6000);
    expect(feedbackDuration("danger", { ms, scale })).toBe(0);
  });
});
