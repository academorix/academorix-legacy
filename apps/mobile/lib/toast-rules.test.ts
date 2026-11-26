import { describe, expect, it } from "vitest";

import {
  configureToastRules,
  feedbackDuration,
  feedbackSettingsFrom,
  toastDuration,
  withToastRules,
} from "./toast-rules";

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
