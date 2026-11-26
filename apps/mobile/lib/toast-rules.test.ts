import { describe, expect, it } from "vitest";

import { feedbackDuration, toastDuration, withToastRules } from "./toast-rules";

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
