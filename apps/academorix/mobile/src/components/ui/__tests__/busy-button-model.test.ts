import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  BUSY_BUTTON_VARIANTS,
  busyAccessibilityState,
  busyContentClass,
  busyContentStyle,
  busyPress,
  busySpinnerColor,
} from "../busy-button-model";

/*
 * ACA-3100: a loading phone button keeps its width, the spinner takes the label's place (never beside or over a
 * visible label), and the label stays the spoken name, with `accessibilityState.busy`. The unit tests run in Node
 * (no React Native runtime), so the rules live in the model and `BusyButton` is checked as source.
 */
const source = readFileSync(new URL("../busy-button.tsx", import.meta.url), "utf8");

describe("BusyButton model (ACA-3100)", () => {
  it.each(BUSY_BUTTON_VARIANTS)(
    "%s, loading: the label is not painted but keeps its place",
    (variant) => {
      void variant;
      expect(busyContentStyle(true)).toEqual({ opacity: 0 });
    },
  );

  it.each(BUSY_BUTTON_VARIANTS)("%s, not loading: unchanged", (variant) => {
    void variant;
    expect(busyContentStyle(false)).toEqual({ opacity: 1 });
  });

  it("the spinner takes the colour each variant gives its label", () => {
    expect(busySpinnerColor("primary")).toBe("accent-foreground");
    expect(busySpinnerColor(undefined)).toBe("accent-foreground");
    for (const v of ["secondary", "tertiary", "outline", "ghost"] as const)
      expect(busySpinnerColor(v)).toBe("default-foreground");
    expect(busySpinnerColor("danger")).toBe("danger-foreground");
    expect(busySpinnerColor("danger-soft")).toBe("danger-soft-foreground");
  });

  it("the content row lays children out with the button's own gap, so not loading looks the same", () => {
    expect(busyContentClass("sm")).toBe("flex-row items-center justify-center gap-1.5");
    expect(busyContentClass(undefined)).toBe("flex-row items-center justify-center gap-2");
    expect(busyContentClass("lg")).toBe("flex-row items-center justify-center gap-2.5");
  });

  it("reports busy to assistive tech and keeps the caller's own state", () => {
    expect(busyAccessibilityState({ busy: true })).toEqual({ disabled: false, busy: true });
    expect(busyAccessibilityState({ busy: false, isDisabled: true })).toEqual({
      disabled: true,
      busy: false,
    });
    expect(
      busyAccessibilityState({ busy: true, accessibilityState: { selected: true, busy: false } }),
    ).toEqual({ selected: true, disabled: false, busy: true });
  });

  it("ignores presses while loading, and only then", () => {
    const press = () => 1;
    expect(busyPress(true, press)).toBeUndefined();
    expect(busyPress(false, press)).toBe(press);
  });
});

describe("BusyButton (source, ACA-3100)", () => {
  it("keeps the label in the layout and the spoken name: opacity, never display none or a removed label", () => {
    expect(source).toContain("style={busyContentStyle(busy)}");
    expect(source).not.toMatch(/display:\s*["']none|className="[^"]*\bhidden\b/);
    // The label is rendered whether or not the button is busy (no `busy ? spinner : label`).
    expect(source).not.toMatch(/busy \? <ButtonSpinner/);
  });

  it("centres the spinner over the content, out of flow and out of the accessibility tree", () => {
    expect(source).toContain('className="absolute inset-0 items-center justify-center"');
    expect(source).toContain("accessibilityElementsHidden");
    expect(source).toContain('importantForAccessibility="no-hide-descendants"');
    expect(source).toContain("<ButtonSpinner variant={variant} />");
  });

  it("passes busy to the button's accessibility state and drops presses", () => {
    expect(source).toContain("accessibilityState={busyAccessibilityState(");
    expect(source).toContain("onPress={busyPress(busy, onPress)}");
  });
});

describe("no phone button draws a spinner beside or over its label (ACA-3100)", () => {
  /** Spinners that are not a button's loading state: page loaders, a status row, a list suffix, branded sign-in. */
  const NOT_A_BUTTON = new Set([
    "src/app/ai/connect.tsx",
    "src/app/camera/index.tsx",
    "src/app/magic-link.tsx",
    "src/app/onboarding.tsx",
    "src/components/auth/social-buttons.tsx",
    "src/components/development/suggestion-row.tsx",
    "src/components/front-desk/desk-tap-to-pay.tsx",
    "src/components/settings/data-export-row.tsx",
    "src/components/ui/busy-button.tsx",
    "src/components/ui/button-spinner.tsx",
  ]);

  it("every other ButtonSpinner sits inside BusyButton", () => {
    const app = fileURLToPath(new URL("../../../../", import.meta.url));
    const hits = execFileSync(
      "git",
      ["-C", app, "grep", "-l", "<ButtonSpinner", "--", "src/*.tsx"],
      {
        encoding: "utf8",
      },
    )
      .split("\n")
      .filter(Boolean)
      .filter((f) => !NOT_A_BUTTON.has(f));
    expect(hits).toEqual([]);
  });
});
