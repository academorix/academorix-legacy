import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { segmentFits } from "../view-segment-fit";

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

describe("view switches never scroll sideways (L21)", () => {
  it("ViewSegment has no scrollable mode and falls back to the library Select", () => {
    const s = read("../view-segment.tsx");
    expect(s).not.toContain("Segment.ScrollView");
    expect(s).not.toContain("scrollable");
    expect(s).toContain("segmentFits(");
    expect(s).toContain("<Select");
  });

  it("no screen asks for a scrolling switch", () => {
    const files = [
      "../../../../app/onboarding.tsx",
      "../../../../app/settings.tsx",
      "../../../../app/notifications/index.tsx",
      "../../../../app/ai/settings.tsx",
      "../../bottom-toolbar/bottom-toolbar.tsx",
      "../../appearance/appearance-editor.tsx",
    ];
    for (const f of files) expect(read(f), f).not.toMatch(/^\s*scrollable\s*$/m);
  });
});
