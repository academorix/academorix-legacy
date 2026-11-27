import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const roles = readFileSync(new URL("../css/roles.css", import.meta.url), "utf8");

describe("console look rules (generated roles.css)", () => {
  it("the sidebar rows keep the standard's 4 px gap", () => {
    expect(roles).toContain("--sidebar-menu-row-gap: calc(var(--spacing) * 1);");
  });

  it("density never takes a touch device under 44 px: controls, rows and the dense sidebar need a fine pointer", () => {
    expect(roles).not.toMatch(/@media \(min-width: 768px\) \{/);
    const dense = roles.match(
      /@media \(min-width: 768px\) and \(pointer: fine\) \{[^@]*?font-size: var\(--density-text\)/,
    );
    expect(dense).toBeTruthy();
    expect(roles).toMatch(
      /@media \(min-width: 768px\) and \(pointer: fine\) \{\s*:root\[data-density="dense"\] \.sidebar \.sidebar__menu-item-content \{\s*min-height: calc\(var\(--spacing\) \* 9\)/,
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
