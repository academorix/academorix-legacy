import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const roles = readFileSync(new URL("../assets/css/roles.css", import.meta.url), "utf8");

describe("console look rules (generated roles.css)", () => {
  it("the sidebar rows keep the standard's 4 px gap", () => {
    expect(roles).toContain("--sidebar-menu-row-gap: calc(var(--spacing) * 1);");
  });

  it("density never takes a touch device under 44 px: controls, rows and the sidebar rows need a fine pointer", () => {
    expect(roles).not.toMatch(/@media \(min-width: 768px\) \{/);
    const dense = roles.match(
      /@media \(min-width: 768px\) and \(pointer: fine\) \{[^@]*?font-size: var\(--density-text\)/,
    );
    expect(dense).toBeTruthy();
    // The rail board (25 Nov, d802060a60): sidebar rows are 44 px, and 32 px (28 px for a section's
    // pages) only from 768 px up with a fine pointer, at every density.
    expect(roles).toMatch(
      /\n {2}\.sidebar \.sidebar__menu-item-content \{\s*min-height: calc\(var\(--spacing\) \* 11\)/,
    );
    expect(roles).toMatch(
      /@media \(min-width: 768px\) and \(pointer: fine\) \{\s*\.sidebar \.sidebar__menu-item-content \{\s*min-height: calc\(var\(--spacing\) \* 8\);\s*\}\s*\.sidebar \.sidebar__menu-item\[aria-level="2"\] \.sidebar__menu-item-content \{\s*min-height: calc\(var\(--spacing\) \* 7\)/,
    );
    // No sidebar row height under 44 px outside a fine-pointer block.
    const outside = roles.replace(
      /@media \(min-width: 768px\) and \(pointer: fine\) \{[^@]*?\n {2}\}\n/g,
      "",
    );
    expect(outside).not.toMatch(
      /\.sidebar__menu-item-content \{\s*min-height: calc\(var\(--spacing\) \* (?:[0-9]|10)(?:\.\d+)?\)/,
    );
  });

  it("today's date in month view is at least as specific as the in-month date rule", () => {
    expect(roles).toContain(
      '.agenda__month-cell:not([data-outside-month="true"]) > .agenda__month-cell-date[data-today="true"]',
    );
    // The today rule comes after the in-month rule (same specificity: the later one wins).
    expect(roles.indexOf('> .agenda__month-cell-date[data-today="true"]')).toBeGreaterThan(
      roles.indexOf("> .agenda__month-cell-date {"),
    );
  });
});
