/*
 * The approval card's accessibility (ACA-2713): every button's spoken label carries the word the
 * person sees (so voice control finds it) in every language, the buttons grow with the text size,
 * an error is announced, and the layout uses start/end only so it mirrors right to left.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

const root = join(import.meta.dirname, "..", "..", "..", "..", "..", "..", "..", "..");
const langDir = join(root, "packages/figentra/i18n/assets/lang");
const languages = readdirSync(langDir)
  .filter((f) => f.endsWith(".json") && !f.startsWith("oversight"))
  .map((f) => f.replace(/\.json$/, ""));
const locale = (l: string): Record<string, string> =>
  JSON.parse(readFileSync(join(langDir, `${l}.json`), "utf8"));
const card = readFileSync(join(import.meta.dirname, "..", "approval-card.tsx"), "utf8");

describe("approval card labels", () => {
  it("covers the app's languages", () => {
    expect(languages).toContain("en");
    expect(languages).toContain("ar");
  });

  for (const lang of languages) {
    it(`${lang}: each button's spoken label contains its visible word`, () => {
      const strings = locale(lang);
      for (const button of ["approve", "edit", "cancel"]) {
        const visible = strings[`mobile.ai.approval.${button}`];
        const spoken = strings[`mobile.ai.approval.${button}A11y`];
        if (visible === undefined || spoken === undefined) continue;
        expect(spoken.toLocaleLowerCase(lang)).toContain(visible.toLocaleLowerCase(lang));
        expect(spoken).toContain("{title}");
      }
    });
  }

  it("every button has a spoken label and grows with the text size", () => {
    // ACA-3100: the approve button is a BusyButton (spinner in place of its label while sending).
    const buttons = card.split(/<(?:Busy)?Button\n/).slice(1);
    expect(buttons).toHaveLength(3);
    for (const b of buttons) {
      expect(b).toMatch(/accessibilityLabel=\{t\("mobile\.ai\.approval\.\w+A11y"/);
      expect(b).toContain('className="h-auto min-h-12 py-2"');
    }
    expect(card).toContain(
      'accessibilityState={{ disabled: sending !== null, busy: sending === "approve" }}',
    );
  });

  it("announces an error and lays out with start/end only", () => {
    expect(card).toMatch(/accessibilityRole="alert"\s+accessibilityLiveRegion="assertive"/);
    expect(card).not.toMatch(
      /\b(?:ml|mr|pl|pr|left|right|text-left|text-right|rounded-l|rounded-r)-/,
    );
    expect(card).not.toMatch(/\b(?:marginLeft|marginRight|paddingLeft|paddingRight)\b/);
  });
});
