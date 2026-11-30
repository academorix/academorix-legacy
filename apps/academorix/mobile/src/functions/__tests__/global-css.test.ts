/**
 * Source-level guard for the phone's one theme layer (global.css): the "C" rules for every control.
 * It reads the stylesheet as text (node environment, no render) and asserts the rules are present
 * with their values, that no custom class uses a state variant the Uniwind parser does not take,
 * and that colours are tokens, never hex.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const css = readFileSync(
  join(fileURLToPath(new URL("../../..", import.meta.url)), "src", "styles", "global.css"),
  "utf8",
);

/** The declaration block of the rule whose selector list includes `selector` (comments dropped). */
function block(selector: string): string {
  const source = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const re = /([^{}]+)\{([^{}]*)\}/g;
  let found = "";
  for (const m of source.matchAll(re)) {
    const selectors = (m[1] ?? "").split(",").map((s) => s.trim());
    if (selectors.includes(selector)) found += (m[2] ?? "") + "\n";
  }
  if (!found) throw new Error(`no rule for ${selector}`);
  return found;
}

/** The rule's declarations on one line, for `toContain`. */
const rule = (selector: string) => block(selector).replace(/\s+/g, " ");

describe("global.css theme layer", () => {
  it("item 1: the dark main action's keyline is a dark green, not the volt face itself", () => {
    expect(css).toContain("--color-keyline: oklch(0.52 0.15 134);");
    // It sits in the dark variant of the theme layer, after the light one.
    expect(css.indexOf("--color-keyline: oklch(0.52 0.15 134);")).toBeGreaterThan(
      css.indexOf("@variant dark"),
    );
  });

  it("item 7: the small button is 44 high", () => {
    expect(rule(".button__root--size-sm")).toContain("height: 44px;");
  });

  it("item 3: the secondary button is flat with the field edge", () => {
    expect(rule(".button__root--variant-secondary")).toContain(
      "background-color: var(--color-surface);",
    );
    expect(rule(".button__root--variant-secondary")).toContain("border-width: 1px;");
    expect(rule(".button__root--variant-secondary")).toContain(
      "border-color: var(--color-field-border);",
    );
  });

  it("item 5: the red key has the danger keyline", () => {
    expect(rule(".button__root--variant-danger")).toContain(
      "border-color: var(--color-danger-keyline);",
    );
    expect(css).toMatch(/--color-danger-keyline: oklch\(/);
  });

  it("item 8: fields carry a 1 px edge in light and dark", () => {
    const count = css.match(/--field-border-width: 1px;/g)?.length ?? 0;
    expect(count).toBe(2);
  });

  it("item 11: segment look A, bordered group, lit thumb, no separator", () => {
    expect(rule(".tabs__list--variant-primary")).toContain(
      "background-color: var(--color-surface);",
    );
    expect(rule(".tabs__list--variant-primary")).toContain(
      "border-color: var(--color-field-border);",
    );
    // THEME-S: the chosen item is the shared segment fill with one 1 px segment edge (the fill alone
    // is under 3:1 against its track), replacing L14's "no second edge" for the segment.
    const thumb = rule(".tabs__indicator--variant-primary");
    expect(thumb).toContain("background-color: var(--color-segment);");
    expect(thumb).toContain("border-width: 1px;");
    expect(thumb).toContain("border-color: var(--color-segment-edge);");
    expect(rule(".tabs__label--is-selected")).toContain(
      "color: var(--color-accent-soft-foreground);",
    );
    expect(rule(".tabs__separator")).toContain("background-color: transparent;");
  });

  it("item 12: a segment option is 44 high", () => {
    expect(rule(".segment__item--size-md")).toContain("min-height: 44px;");
    expect(rule(".segment__item--size-lg")).toContain("min-height: 44px;");
  });

  it("item 14: secondary tabs, lit flat block and no underline", () => {
    expect(rule(".tabs__list--variant-secondary")).toContain("border-bottom-width: 0;");
    expect(rule(".tabs__indicator--variant-secondary")).toContain("border-bottom-width: 0;");
    expect(rule(".tabs__indicator--variant-secondary")).toContain(
      "background-color: var(--color-accent-soft);",
    );
  });

  it("item 17: chosen chips take the library's selected look", () => {
    expect(rule(".toggle-button__root--is-selected")).toContain("border-color: var(--color-mark);");
    expect(rule(".toggle-button__root--variant-default--is-selected-false")).toContain(
      "border-color: var(--color-field-border);",
    );
  });

  it("lead rule L6: no recipe in the layer sets a font family (Arabic keeps its font)", () => {
    const source = css.replace(/\/\*[\s\S]*?\*\//g, "");
    const start = source.indexOf("THE ONE LOOK FOR EVERY CONTROL");
    // The newer rules sit after the marker comment; none of them names a face.
    expect(source.slice(Math.max(0, start))).not.toMatch(/font-family\s*:/);
  });

  it("no custom class uses a state variant (active:, focus:, ios:, android:)", () => {
    const source = css.replace(/\/\*[\s\S]*?\*\//g, "");
    expect(source).not.toMatch(/(^|[\s.,{;])(active|focus|hover|ios|android|disabled):/m);
    expect(source).not.toMatch(/:(active|focus|hover)\b/);
  });

  it("colours are tokens: the new C rules hold no hex literal", () => {
    const start = css.indexOf("THE ONE LOOK FOR EVERY CONTROL");
    expect(start).toBeGreaterThan(0);
    expect(css.slice(start)).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
  });

  it("surface ladder: a table header is on the surface (no grey band), hairline below; chosen rows are an accent tint", () => {
    expect(rule(".table__column--variant-secondary")).toContain("background-color: transparent");
    expect(rule(".table__column--variant-secondary")).toContain(
      "border-bottom-color: var(--color-border)",
    );
    expect(rule(".table__column-label")).toContain("text-transform: uppercase");
    expect(rule(".table__row--variant-secondary--is-selected")).toContain(
      "background-color: var(--color-accent-soft)",
    );
    expect(rule(".table__row--variant-secondary--is-pressed")).toContain(
      "var(--color-accent-soft)",
    );
    // Arabic letters join: the small-caps label takes no letter-spacing.
    expect(rule(".table__column-label")).not.toContain("letter-spacing");
  });
});
