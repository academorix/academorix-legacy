import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { segmentFits } from "../segmented-control-fit";
import {
  countTone,
  INDICATOR_BEZIER,
  INDICATOR_MS,
  resolveSelectedKey,
  SEGMENT_HEIGHT_PT,
  THUMB_RADIUS_PT,
  thumbJumps,
  thumbTranslate,
  touchSlop,
  TRACK_RADIUS_PT,
} from "../segmented-control-model";

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

describe("segmentFits (L21)", () => {
  it("short labels in equal parts fit on a phone", () => {
    expect(segmentFits({ labels: ["Light", "Dark", "System"], width: 343 })).toBe(true);
    expect(segmentFits({ labels: ["Day", "Week"], width: 343 })).toBe(true);
  });

  it("one long label among several makes the group a Select", () => {
    expect(
      segmentFits({ labels: ["All", "Unread", "Announcements and reminders"], width: 343 }),
    ).toBe(false);
  });

  it("a larger font scale tips the same options into a Select", () => {
    const labels = ["Instant", "Daily", "Weekly"];
    expect(segmentFits({ labels, width: 343, fontScale: 1 })).toBe(true);
    expect(segmentFits({ labels, width: 343, fontScale: 1.6 })).toBe(false);
  });

  it("a narrower screen tips it too, and a font scale below 1 never helps", () => {
    const labels = ["Everyone", "Coaches", "Parents"];
    expect(segmentFits({ labels, width: 343 })).toBe(true);
    expect(segmentFits({ labels, width: 240 })).toBe(false);
    expect(segmentFits({ labels, width: 240, fontScale: 0.5 })).toBe(
      segmentFits({ labels, width: 240, fontScale: 1 }),
    );
  });

  it("counts characters, not UTF-16 units (Arabic and emoji safe) and no labels fits", () => {
    expect(segmentFits({ labels: [], width: 100 })).toBe(true);
    expect(segmentFits({ labels: ["عربي", "روسي"], width: 343 })).toBe(true);
  });
});

describe("SegmentedControl rules (ui.md 5g.17, ACA-3099)", () => {
  it("segments are 32 pt, 28 small and 40 large, and every size answers a 44 pt touch", () => {
    expect(SEGMENT_HEIGHT_PT).toEqual({ sm: 28, md: 32, lg: 40 });
    for (const size of ["sm", "md", "lg"] as const) {
      const slop = touchSlop(size);
      expect(SEGMENT_HEIGHT_PT[size] + slop.top + slop.bottom).toBeGreaterThanOrEqual(44);
      expect(slop.top).toBe(slop.bottom);
    }
  });

  it("the thumb's corners are the track's minus 4 pt (10 and 6)", () => {
    expect(TRACK_RADIUS_PT).toBe(10);
    expect(THUMB_RADIUS_PT).toBe(6);
  });

  it("the thumb slides from the left in LTR and from the right in Arabic", () => {
    // Three 100 pt segments after the 4 pt inset, on a 308 pt track.
    expect(thumbTranslate({ x: 4, width: 100, trackWidth: 308, isRTL: false })).toBe(4);
    expect(thumbTranslate({ x: 104, width: 100, trackWidth: 308, isRTL: false })).toBe(104);
    // In Arabic the first option sits at the right (x 204): the thumb stays at the start (-4 pt
    // from the right edge's anchor), and the last option (x 4) is a slide to the left.
    expect(thumbTranslate({ x: 204, width: 100, trackWidth: 308, isRTL: true })).toBe(-4);
    expect(thumbTranslate({ x: 4, width: 100, trackWidth: 308, isRTL: true })).toBe(-204);
  });

  it("the thumb jumps on its first placement and under reduced motion, and slides otherwise", () => {
    expect(thumbJumps({ isPlaced: false, isReduced: false })).toBe(true);
    expect(thumbJumps({ isPlaced: true, isReduced: true })).toBe(true);
    expect(thumbJumps({ isPlaced: true, isReduced: false })).toBe(false);
  });

  it("only an actionable count wears the brand green; an information count stays quiet", () => {
    expect(countTone({})).toBe("none");
    expect(countTone({ count: 3 })).toBe("quiet");
    expect(countTone({ count: 2, isCountActionable: true })).toBe("actionable");
    expect(countTone({ count: 0, isCountActionable: true })).toBe("quiet");
  });

  it("the chosen key is the controlled one, else the person's own, else the first item", () => {
    const items = [
      { id: "day", label: "Day" },
      { id: "week", label: "Week" },
    ] as const;
    expect(resolveSelectedKey({ items, selectedKey: "week" })).toBe("week");
    expect(resolveSelectedKey({ items, ownKey: "week" })).toBe("week");
    expect(resolveSelectedKey({ items })).toBe("day");
    expect(resolveSelectedKey({ items: [] })).toBeUndefined();
  });

  it("the slide and corners match the shared tokens the phone declares", () => {
    const css = read("../../../styles/global.css");
    expect(css).toContain(`--duration-indicator: ${INDICATOR_MS}ms;`);
    expect(css).toContain(`--ease-indicator: cubic-bezier(${INDICATOR_BEZIER.join(", ")});`);
    expect(css).toContain(`--radius-control: ${TRACK_RADIUS_PT}px;`);
    expect(css).toContain(`--radius-control-inner: ${THUMB_RADIUS_PT}px;`);
  });
});

describe("SegmentedControl source (ui.md 5g.17)", () => {
  const s = read("../segmented-control.tsx");

  it("is a radio group of radios with their checked state", () => {
    expect(s).toContain('accessibilityRole="radiogroup"');
    expect(s).toContain('accessibilityRole="radio"');
    expect(s).toContain("checked: isSelected");
  });

  it("plays the selection tick through the haptics module only", () => {
    expect(s).toContain("Haptics.selectionAsync()");
    expect(s).not.toContain('from "expo-haptics"');
  });

  it("is a borderless tinted track with a raised surface thumb: no lime, no outline, no accent", () => {
    expect(s).toContain("bg-surface-secondary");
    expect(s).toContain("bg-surface ");
    expect(s).toContain("shadow-surface");
    expect(s).not.toMatch(/\b(?:bg|text|border)-(?:accent|volt|segment)\b/);
    expect(s).not.toMatch(/\bborder(?:-\d)?\b(?!-)/);
    expect(s).not.toMatch(/\b(?:ring|outline)-/);
  });

  it("labels are 14 pt medium, the chosen one ink and the others muted", () => {
    expect(s).toContain('"font-body-medium text-sm"');
    expect(s).toContain('isSelected ? "text-foreground" : "text-muted"');
  });

  it("has no scrollable mode and falls back to the library Select (L21)", () => {
    expect(s).not.toContain("ScrollView");
    expect(s).not.toContain("scrollable");
    expect(s).toContain("segmentFits(");
    expect(s).toContain("<Select");
  });

  it("the thumb reads reduced motion from the app's motion module", () => {
    const hook = read("../use-segment-thumb.ts");
    expect(hook).toContain('from "@/src/components/motion/motion"');
    expect(hook).toContain("I18nManager.isRTL");
  });
});

describe("the phone has one segmented control (ui.md 5g.17)", () => {
  const files = [
    "../../../app/ai/permissions.tsx",
    "../../../app/ai/settings.tsx",
    "../../../app/avatar.tsx",
    "../../../app/coach/(today)/schedule.tsx",
    "../../../app/contact-preferences/[athleteId].tsx",
    "../../../app/messages/index.tsx",
    "../../../app/messages/new.tsx",
    "../../../app/notifications/index.tsx",
    "../../../app/notifications/preferences.tsx",
    "../../../app/onboarding.tsx",
    "../../../app/safety/verify/[eventId].tsx",
    "../../../app/settings.tsx",
    "../../../app/stories/drafts.tsx",
    "../../ai/chat/quality-mode-picker.tsx",
    "../../appearance/appearance-editor.tsx",
    "../../bottom-toolbar/bottom-toolbar.tsx",
    "../../family/schedule-view.tsx",
    "../../goals/goal-form.tsx",
    "../../settings/coach-exceptions.tsx",
    "../../staff/me-id-panel.tsx",
    "../../wallet/ticket-panel.tsx",
  ];

  it("every switch is the SegmentedControl; ViewSegment and a direct Pro Segment are retired", () => {
    for (const f of files) {
      const src = read(f);
      expect(src, f).toContain("<SegmentedControl");
      expect(src, f).not.toContain("ViewSegment");
      expect(src, f).not.toMatch(/import \{[^}]*\bSegment\b[^}]*\} from "heroui-native-pro"/);
    }
  });

  it("no screen asks for a scrolling switch", () => {
    for (const f of files) expect(read(f), f).not.toMatch(/^\s*scrollable\s*$/m);
  });
});
