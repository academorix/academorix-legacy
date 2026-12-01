/*
 * The pure parts of the moved console parts (ACA-1292): where a sub-page's Back goes, the missing
 * provider error, when a label draws a help button, the chips' looks and the pager's typing guard.
 */
import { describe, expect, it } from "vitest";

import { hasHelp } from "../../inline-help";
import { requireKitText, type ConsoleKitText } from "../../kit-text";
import { isTypingTarget, PAGER_KEYS } from "../../record-pager";
import {
  ATTENTION_LOOK,
  DIMENSION_STYLE,
  ELIGIBILITY_LOOK,
  LIFECYCLE_LOOK,
  type StatusTone,
} from "../../status-chip";
import { hasInAppPrevious } from "../../sub-page-header";

describe("hasInAppPrevious", () => {
  it("is true only for a positive whole idx", () => {
    expect(hasInAppPrevious({ idx: 1 })).toBe(true);
    expect(hasInAppPrevious({ idx: 7, key: "x" })).toBe(true);
  });

  it("is false for the entry the tab arrived on and for anything else", () => {
    expect(hasInAppPrevious({ idx: 0 })).toBe(false);
    expect(hasInAppPrevious({ idx: -1 })).toBe(false);
    expect(hasInAppPrevious({ idx: 1.5 })).toBe(false);
    expect(hasInAppPrevious({ idx: "2" })).toBe(false);
    expect(hasInAppPrevious({})).toBe(false);
    expect(hasInAppPrevious(null)).toBe(false);
    expect(hasInAppPrevious(undefined)).toBe(false);
    expect(hasInAppPrevious(3)).toBe(false);
  });
});

describe("requireKitText", () => {
  // Only the words this test reads; the rest of the catalogue plays no part in it.
  const text = {
    back: "Back",
    pagerLabel: "Previous and next record",
    pagerPrevious: "Previous record",
    pagerNext: "Next record",
    pagerPosition: (index: number, total: number) => `${index} of ${total}`,
    helpAbout: (label: string) => `About ${label}`,
    helpChanges: "What it changes",
    helpExample: "Example",
    helpLearnMore: "Learn more",
    lockedWhy: (label: string) => `Why ${label} is not available`,
  } as ConsoleKitText;

  it("hands back the provider's words", () => {
    expect(requireKitText(text)).toBe(text);
  });

  it("names the missing provider instead of drawing a nameless button", () => {
    expect(() => requireKitText(null)).toThrow(/ConsoleKitProvider/);
  });
});

describe("hasHelp", () => {
  it("draws a button only when the card says something", () => {
    expect(hasHelp(undefined)).toBe(false);
    expect(hasHelp({})).toBe(false);
    expect(hasHelp({ whatItIs: undefined, example: "" })).toBe(false);
    expect(hasHelp({ whatItIs: "The region the academy is in." })).toBe(true);
    expect(hasHelp({ learnMore: { href: "/help/regions" } })).toBe(true);
  });
});

describe("status looks", () => {
  const tones: readonly StatusTone[] = ["default", "accent", "success", "warning", "danger"];
  const all = { ...LIFECYCLE_LOOK, ...ELIGIBILITY_LOOK, ...ATTENTION_LOOK };

  it("gives every status a known tone and an icon (never colour alone)", () => {
    expect(Object.keys(all)).toHaveLength(9 + 4 + 4);
    for (const [status, look] of Object.entries(all)) {
      expect(tones, status).toContain(look.tone);
      expect(look.icon, status).toBeTypeOf("function");
    }
  });

  it("keeps the console's tones for the words that warn", () => {
    expect(LIFECYCLE_LOOK.failed.tone).toBe("danger");
    expect(LIFECYCLE_LOOK.pending.tone).toBe("warning");
    expect(ELIGIBILITY_LOOK.ineligible.tone).toBe("danger");
    expect(ATTENTION_LOOK.action_required.tone).toBe("danger");
  });

  it("tells the three token sets apart by shape as well as colour (spec 056 §9)", () => {
    expect(DIMENSION_STYLE.status).toEqual({ variant: "soft" });
    expect(DIMENSION_STYLE.eligibility.variant).toBe("tertiary");
    expect(DIMENSION_STYLE.eligibility.className).toContain("rounded-control");
    expect(DIMENSION_STYLE.attention.variant).toBe("primary");
    expect(DIMENSION_STYLE.attention.className).toContain("rounded-full");
  });
});

describe("record pager keys", () => {
  it("binds the list's own row keys", () => {
    expect(PAGER_KEYS).toEqual({ prev: "K", next: "J" });
  });

  it("never treats a missing or non-element target as typing", () => {
    expect(isTypingTarget(null)).toBe(false);
    expect(isTypingTarget({} as EventTarget)).toBe(false);
  });
});
