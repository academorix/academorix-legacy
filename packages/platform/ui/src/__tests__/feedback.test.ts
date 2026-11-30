import { describe, expect, it } from "vitest";

import {
  configureToastRules,
  FEEDBACK_MAX_VISIBLE,
  FEEDBACK_MS,
  FEEDBACK_SETTING_KEYS,
  feedbackDuration,
  feedbackSettingsFrom,
  KEEP_LONGER_SCALE,
  toastDuration,
  withToastRules,
} from "../core/feedback";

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

describe("feedbackDuration", () => {
  it("follows ui.md 5g.8: 4 s success and info, 6 s warning, danger stays", () => {
    expect(feedbackDuration("success")).toBe(4000);
    expect(feedbackDuration("info")).toBe(4000);
    expect(feedbackDuration("warning")).toBe(6000);
    expect(feedbackDuration("danger")).toBe(0);
    expect(feedbackDuration("loading")).toBe(0);
  });

  it("gives a toast with an action 8 s and never shortens on scale", () => {
    expect(feedbackDuration("success", { hasAction: true })).toBe(8000);
    expect(feedbackDuration("info", { scale: 1.5 })).toBe(6000);
    expect(feedbackDuration("info", { scale: 0.5 })).toBe(4000);
  });
});

describe("toastDuration", () => {
  it("maps heroui-native variants", () => {
    expect(toastDuration(undefined)).toBe(4000);
    expect(toastDuration("accent")).toBe(4000);
    expect(toastDuration("warning")).toBe(6000);
    expect(toastDuration("danger")).toBe("persistent");
    expect(toastDuration("unknown")).toBe(4000);
  });
});

describe("withToastRules", () => {
  it("leaves a string toast and a caller's own duration alone", () => {
    expect(withToastRules("Saved")).toBe("Saved");
    expect(withToastRules({ variant: "danger", duration: 3000 })).toEqual({
      variant: "danger",
      duration: 3000,
    });
  });

  it("fills in the duration from variant and action", () => {
    expect(withToastRules({ variant: "success", label: "Saved" } as never)).toEqual({
      variant: "success",
      label: "Saved",
      duration: 4000,
    });
    expect(withToastRules({ variant: "success", actionLabel: "Undo" })).toMatchObject({
      duration: 8000,
    });
    expect(withToastRules({ variant: "danger" })).toMatchObject({ duration: "persistent" });
  });
});

describe("the live settings (ACA-1962)", () => {
  it("Ops' defaults and the member's switch change the times; the defaults come back", () => {
    configureToastRules(
      feedbackSettingsFrom([
        { key: "ui.feedback.toastMs.success", value: 5000 },
        { key: "accessibility.keepMessagesLonger", value: true },
      ]),
    );
    expect(toastDuration("success")).toBe(10000);
    expect(toastDuration("warning")).toBe(12000);
    expect(toastDuration("danger")).toBe("persistent");
    configureToastRules(feedbackSettingsFrom(undefined));
    expect(toastDuration("success")).toBe(4000);
  });

  it("a missing, non-integer or out-of-bounds row is its default; only true turns the switch on", () => {
    const s = feedbackSettingsFrom([
      { key: "ui.feedback.toastMs.success", value: 500 },
      { key: "ui.feedback.toastMs.info", value: 4500.5 },
      { key: "ui.feedback.toastMs.warning", value: "9000" },
      { key: "ui.feedback.toastMs.withAction", value: 20000 },
      { key: "accessibility.keepMessagesLonger", value: "true" },
    ]);
    expect(s.ms).toEqual({ success: 4000, info: 4000, warning: 6000, withAction: 20000 });
    expect(s.scale).toBe(1);
  });
});
