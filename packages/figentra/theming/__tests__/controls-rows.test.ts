import { existsSync, readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

/*
 * K5 (lead's clarifications, UI-STANDARD-NOTICE.md) lives in assets/css/controls-rows.css, the second half
 * of the C look; this test boards with that file (moved here unchanged from
 * controls-clarifications.test.ts, which reads only the files on its own piece).
 */
// controls-rows.css is this piece's file; controls.css (the first half) is read where present.
const rules = ["../assets/css/controls.css", "../assets/css/controls-rows.css"]
  .map((f) => new URL(f, import.meta.url))
  .filter((u) => existsSync(u))
  .map((u) => readFileSync(u, "utf8"))
  .join("\n")
  .replace(/\/\*[\s\S]*?\*\//g, "");

describe("controls-rows.css: touch targets", () => {
  it("K5: 44 px targets on a narrow screen or a touch pointer, the close button included", () => {
    const block = rules.match(
      /@media \(max-width: 767px\), \(pointer: coarse\) \{([\s\S]*?)\n  \}/,
    );
    expect(block, "touch OR width, not touch AND width").toBeTruthy();
    expect(block![1]).toMatch(/\.tabs__tab/);
    // L16: a search box or grouped field in a toolbar is as tall as the buttons beside it.
    expect(block![1]).toMatch(/\.input-group,\s*\.search-field__group,/);
    expect(block![1]).toMatch(/\.close-button \{\s*min-width: 44px;\s*min-height: 44px;/);
    expect(rules).not.toMatch(/@media \(max-width: 767px\) and \(pointer: coarse\)/);
  });
});

describe("controls-rows.css: one desktop control height (THEME-H, ACA-968)", () => {
  const block = rules.match(/@media \(min-width: 768px\) and \(pointer: fine\) \{([\s\S]*?)\n  \}/);

  it("is 32 px, the standard step, with a fine pointer from 768 px up only", () => {
    expect(block).toBeTruthy();
    expect(block![1]).toMatch(/--control-h: calc\(var\(--spacing, 0\.25rem\) \* 8\);/);
  });

  it("the search group, fields, select trigger and buttons share it; icon-only stays square", () => {
    expect(block![1]).toMatch(
      /\.search-field__group,[\s\S]*\.select__trigger,[\s\S]*\.button:not\(\.button--sm, \.button--lg\) \{\s*height: var\(--control-h\);\s*min-height: var\(--control-h\);/,
    );
    expect(block![1]).toMatch(
      /\.button--icon-only:not\(\.button--sm, \.button--lg\) \{\s*width: var\(--control-h\);\s*min-width: var\(--control-h\);/,
    );
  });
});
