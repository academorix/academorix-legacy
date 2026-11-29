import { describe, expect, it } from "vitest";

import {
  noticeAccessibility,
  noticeBodyClass,
  noticeBoxClass,
  noticeColumnClass,
  noticeFontCap,
  noticeIconName,
  noticeIconSize,
  noticeIsGrouped,
  noticeRowClass,
  noticeSpokenLabel,
  noticeTitleClass,
  noticeTone,
} from "../notice-model";

describe("noticeIconName", () => {
  it("gives every tone its own icon, so colour is never the only signal", () => {
    const names = (["info", "success", "warning", "danger"] as const).map(noticeIconName);
    expect(new Set(names).size).toBe(4);
    expect(noticeIconName("warning")).toBe("triangle-alert");
    expect(noticeIconName("danger")).toBe("circle-alert");
  });
});

describe("noticeTone", () => {
  it("uses the soft foreground pair for the coloured tones and muted for info", () => {
    expect(noticeTone("warning")).toEqual({
      fg: "text-warning-soft-foreground",
      iconColor: "warning-soft-foreground",
    });
    expect(noticeTone("info")).toEqual({ fg: "text-foreground", iconColor: "muted" });
  });
});

describe("noticeBoxClass", () => {
  it("is the callout box by default: the family corner (xl), hairline, p-4", () => {
    expect(noticeBoxClass({ tone: "warning" })).toBe(
      "rounded-xl border border-warning p-4 bg-warning-soft",
    );
  });

  it("drops the hairline and tightens the padding for a compact note", () => {
    expect(noticeBoxClass({ tone: "warning", compact: true, radius: "lg", bordered: false })).toBe(
      "rounded-lg p-3 bg-warning-soft",
    );
  });

  it("spaces the parts only when something sits above or below the row", () => {
    expect(noticeBoxClass({ tone: "info", spaced: true })).toContain("gap-2");
    expect(noticeBoxClass({ tone: "info" })).not.toContain("gap-2");
  });

  it("info is the quiet secondary surface with the border colour", () => {
    expect(noticeBoxClass({ tone: "info" })).toBe(
      "rounded-xl border border-border p-4 bg-surface-secondary",
    );
  });
});

describe("row, icon and column", () => {
  it("roomy leaves 12 between icon and words and a 20 icon; compact 8 and 16", () => {
    expect(noticeRowClass(false)).toBe("flex-row items-start gap-3");
    expect(noticeRowClass(true)).toBe("flex-row items-start gap-2");
    expect(noticeIconSize(false)).toBe(20);
    expect(noticeIconSize(true)).toBe(16);
  });

  it("centres the row on request", () => {
    expect(noticeRowClass(false, "center")).toBe("flex-row items-center gap-3");
  });

  it("the column closes its gap to 2 when tight", () => {
    expect(noticeColumnClass(false)).toBe("min-w-0 flex-1 gap-1");
    expect(noticeColumnClass(true)).toBe("min-w-0 flex-1 gap-0.5");
  });
});

describe("text classes", () => {
  it("the title is bold and base, or semibold and small when compact, in the tone colour", () => {
    expect(noticeTitleClass("danger", false)).toBe(
      "font-body-bold text-base text-danger-soft-foreground",
    );
    expect(noticeTitleClass("danger", true)).toBe(
      "font-body-semibold text-sm text-danger-soft-foreground",
    );
  });

  it("words under a title are plain foreground; alone they take the tone colour", () => {
    expect(noticeBodyClass("warning", true)).toBe("font-body text-sm text-foreground");
    expect(noticeBodyClass("warning", false)).toBe(
      "font-body text-sm text-warning-soft-foreground",
    );
  });

  it("the calm form loosens the line height and caps the text size at 1.4", () => {
    expect(noticeBodyClass("info", false, true)).toBe(
      "font-body text-sm leading-5 text-foreground",
    );
    expect(noticeFontCap(true)).toBe(1.4);
    expect(noticeFontCap(false)).toBeUndefined();
  });
});

describe("noticeAccessibility", () => {
  it("a danger notice is an alert by default and the other tones a polite status", () => {
    expect(noticeAccessibility("danger")).toEqual({
      accessibilityRole: "alert",
      accessibilityLiveRegion: undefined,
    });
    for (const tone of ["info", "success", "warning"] as const) {
      expect(noticeAccessibility(tone)).toEqual({
        accessibilityRole: undefined,
        accessibilityLiveRegion: "polite",
      });
    }
  });

  it("the screen can say otherwise: none is plain, alert interrupts", () => {
    expect(noticeAccessibility("danger", "none")).toEqual({
      accessibilityRole: undefined,
      accessibilityLiveRegion: undefined,
    });
    expect(noticeAccessibility("warning", "alert").accessibilityRole).toBe("alert");
  });

  it("an explicit live region wins, including alert with polite", () => {
    expect(noticeAccessibility("warning", "alert", "polite")).toEqual({
      accessibilityRole: "alert",
      accessibilityLiveRegion: "polite",
    });
    expect(noticeAccessibility("info", undefined, "none").accessibilityLiveRegion).toBe("none");
  });
});

describe("noticeSpokenLabel", () => {
  it("reads the title, then the words", () => {
    expect(noticeSpokenLabel("Offline", "Changes wait here.")).toBe("Offline. Changes wait here.");
  });

  it("reads one of them when the other is missing or not plain text", () => {
    expect(noticeSpokenLabel("Offline", undefined)).toBe("Offline");
    expect(noticeSpokenLabel("Offline", { not: "text" })).toBe("Offline");
    expect(noticeSpokenLabel(undefined, "Held for a moderator")).toBe("Held for a moderator");
    expect(noticeSpokenLabel(undefined, undefined)).toBeUndefined();
  });
});

describe("noticeIsGrouped", () => {
  it("groups a notice unless an action sits inside it", () => {
    expect(noticeIsGrouped(false)).toBe(true);
    expect(noticeIsGrouped(true)).toBe(false);
  });

  it("the screen's own choice wins", () => {
    expect(noticeIsGrouped(true, true)).toBe(true);
    expect(noticeIsGrouped(false, false)).toBe(false);
  });
});
