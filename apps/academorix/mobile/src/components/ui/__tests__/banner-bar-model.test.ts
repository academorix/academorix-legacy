import { describe, expect, it } from "vitest";

import {
  bannerBarClass,
  bannerRole,
  bannerShowsAction,
  bannerShowsDismiss,
  bannerTone,
  bannerTopPadding,
} from "../banner-bar-model";

describe("bannerBarClass", () => {
  it("fills with the soft tone and keeps 16 at the sides and 12 below", () => {
    expect(bannerBarClass("warning")).toBe("bg-warning-soft px-4 pb-3");
  });

  it("snug closes the bottom padding to 8", () => {
    expect(bannerBarClass("warning", true)).toBe("bg-warning-soft px-4 pb-2");
  });

  it("every tone has its own fill token", () => {
    expect(bannerBarClass("info")).toContain("bg-surface-secondary");
    expect(bannerBarClass("success")).toContain("bg-success-soft");
    expect(bannerBarClass("danger")).toContain("bg-danger-soft");
  });
});

describe("bannerTopPadding", () => {
  it("is the safe-area inset plus 8", () => {
    expect(bannerTopPadding(47)).toBe(55);
    expect(bannerTopPadding(0)).toBe(8);
  });

  it("never goes below 8 for a bad inset", () => {
    expect(bannerTopPadding(-5)).toBe(8);
  });
});

describe("bannerRole", () => {
  it("is a quiet summary, and an alert only for danger", () => {
    expect(bannerRole("warning")).toBe("summary");
    expect(bannerRole("info")).toBe("summary");
    expect(bannerRole("danger")).toBe("alert");
  });

  it("the screen can set it or turn it off", () => {
    expect(bannerRole("warning", "alert")).toBe("alert");
    expect(bannerRole("danger", "none")).toBeUndefined();
  });
});

describe("actions", () => {
  it("shows the action only with its words and a handler", () => {
    const run = () => undefined;
    expect(bannerShowsAction("Set up now", run)).toBe(true);
    expect(bannerShowsAction("Set up now")).toBe(false);
    expect(bannerShowsAction("", run)).toBe(false);
    expect(bannerShowsAction(undefined, run)).toBe(false);
  });

  it("shows the dismiss control only with a name and a handler", () => {
    const run = () => undefined;
    expect(bannerShowsDismiss("Later", run)).toBe(true);
    expect(bannerShowsDismiss(undefined, run)).toBe(false);
    expect(bannerShowsDismiss("Later")).toBe(false);
  });
});

describe("bannerTone", () => {
  it("shares the notice tone colours", () => {
    expect(bannerTone("warning").fg).toBe("text-warning-soft-foreground");
    expect(bannerTone("warning").iconColor).toBe("warning-soft-foreground");
  });
});
