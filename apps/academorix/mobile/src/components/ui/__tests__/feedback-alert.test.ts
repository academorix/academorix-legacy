import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/*
 * The phone's feedback family (ui.md 5g.8, ACA-1961): one FeedbackAlert with the six statuses; Callout
 * and the offline banner are built on it; only danger interrupts a screen reader; labels stay.
 * Read from the source: the components import React Native, which the unit runner does not load.
 */
const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const alert = read("../feedback-alert.tsx");
const callout = read("../../safety/callout.tsx");
const banner = read("../offline-banner.tsx");

describe("FeedbackAlert", () => {
  it("has the six statuses, each with an icon (loading: a spinner)", () => {
    for (const s of ["neutral", "success", "warning", "danger", "ai", "loading"])
      expect(alert).toMatch(new RegExp(`\\n  ${s}: \\{`));
    expect(alert).toMatch(/ai: \{ status: "default", box: NEUTRAL_BOX, icon: Sparkles/);
    expect(alert).toMatch(/loading: \{ status: "default", box: NEUTRAL_BOX, icon: null/);
    expect(alert).toMatch(/<Spinner size="sm" \/>/);
  });

  it("is a soft tint with one edge and the family corner, never a bar", () => {
    expect(alert).toMatch(
      /`rounded-xl border p-4 shadow-none \$\{FEEDBACK_ALERT\[status\]\.box\}`/,
    );
    expect(alert).not.toMatch(/border-[se]-\d|border-l-|border-r-|border-start/);
    expect(alert).not.toMatch(/bg-accent/);
  });

  it("only danger is an alert unless the caller asks", () => {
    expect(alert).toMatch(/role \?\? \(status === "danger" \? "alert" : undefined\)/);
  });

  it("keeps an accessible label, and lets a rich body be read in order", () => {
    expect(alert).toMatch(/accessibilityLabel=\{onPress \? undefined : label\}/);
    expect(alert).toMatch(/accessibilityRole="button"/);
  });
});

describe("built on FeedbackAlert", () => {
  it("Callout maps info to neutral and keeps its props", () => {
    expect(callout).toMatch(
      /import \{ FeedbackAlert, type FeedbackStatus \} from "@\/src\/components\/ui\/feedback-alert"/,
    );
    expect(callout).toMatch(/info: "neutral"/);
    expect(callout).toMatch(/safety\.callout\.\$\{tone\}/);
    expect(callout).not.toMatch(/<Notice\b/);
  });

  it("the offline banner is a warning alert with its label and live region", () => {
    expect(banner).toMatch(/<FeedbackAlert\s+status="warning"/);
    expect(banner).toMatch(/accessibilityLabel=/);
    expect(banner).toMatch(/liveRegion="polite"/);
    expect(banner).toMatch(/testID="banner\.offline"/);
    expect(banner).not.toMatch(/<Notice\b/);
  });
});
