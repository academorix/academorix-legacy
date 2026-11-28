import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

/*
 * Lead verdict K1: the current sidebar item keeps a visible keyboard focus ring. When K1 was given
 * (18 Nov) the current item carried a 3 px bar drawn with box-shadow, which hid HeroUI Pro's ring, so
 * roles.css drew bar and ring together. ui.md "Selected / current" has no bar ("never a bar on one
 * side"), and the console design of 25 Nov took it off: the current page is the accent-soft fill and
 * the strong weight, and the keyboard ring stays Pro's. The rule K1 guards still holds in both
 * directions: nothing roles.css sets on the current item may hide the ring.
 */
const roles = readFileSync(new URL("../css/roles.css", import.meta.url), "utf8");

/** Innermost rules (selector, body) of the generated sheet; @media and @layer wrappers are skipped. */
const rules = [...roles.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({
  selector: m[1]!.replace(/\/\*[\s\S]*?\*\//g, "").trim(),
  body: m[2]!,
}));
const currentItem = rules.filter((r) =>
  /\.sidebar__menu-item(:is\([^)]*)?\[data-current="true"\]/.test(r.selector),
);
const expanded = currentItem.filter((r) => !r.selector.includes('[data-state="collapsed"]'));
const collapsed = currentItem.filter((r) => r.selector.includes('[data-state="collapsed"]'));

describe("the current sidebar item keeps a visible keyboard focus ring (K1)", () => {
  it("left to right: no bar, and nothing on the current item hides the ring", () => {
    expect(expanded.length).toBeGreaterThan(0);
    expect(roles).not.toMatch(/inset -?3px 0 0 var\(--mark\)/);
    for (const r of expanded) {
      expect(r.body, r.selector).not.toMatch(/box-shadow\s*:/);
      expect(r.body, r.selector).not.toMatch(/outline\s*:/);
    }
    // The folded rail draws its own 1 px ring on the current icon, so it adds the focus ring itself.
    expect(roles).toContain(
      '.sidebar[data-state="collapsed"] .sidebar__menu-item:is([data-current="true"], [data-holds-current="true"])[data-focus-visible="true"] .sidebar__menu-item-content,',
    );
    expect(roles).toContain("box-shadow: inset 0 0 0 1px var(--mark), 0 0 0 2px var(--focus);");
    const collapsedFocus = collapsed.filter(
      (c) => /box-shadow\s*:/.test(c.body) && /data-focus-visible|:focus-visible/.test(c.selector),
    );
    expect(collapsedFocus.length).toBeGreaterThan(0);
    for (const r of collapsedFocus) expect(r.body, r.selector).toContain("0 0 0 2px var(--focus)");
  });

  it("right to left: nothing flips, and the ring stays", () => {
    for (const r of currentItem) expect(r.selector).not.toContain(":dir(rtl)");
    expect(roles).not.toMatch(/\[data-current="true"\][^{]*:dir\(rtl\)[^{]*\{[^}]*box-shadow/);
  });
});
