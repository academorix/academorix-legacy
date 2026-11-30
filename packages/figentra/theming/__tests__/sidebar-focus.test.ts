import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

/*
 * Lead verdict K1: the current sidebar item keeps a visible keyboard focus ring. When K1 was given
 * (18 Nov) the current item carried a 3 px bar drawn with box-shadow, which hid HeroUI Pro's ring, so
 * roles.css drew bar and ring together. ui.md "Selected / current" has no bar ("never a bar on one
 * side"), and the console design of 25 Nov took it off: the current page is the accent-soft fill and
 * the strong weight, and the keyboard ring stays Pro's. The owner test round of 27 Nov gave the open
 * rail's current item the same 1 px inset ring in the accent tint (`--lit-edge`) as every selected
 * item; Pro's ring is a box-shadow too, so a focused current item draws both. The rule K1 guards
 * still holds in both directions: nothing roles.css sets on the current item may hide the ring.
 */
const roles = readFileSync(new URL("../assets/css/roles.css", import.meta.url), "utf8");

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
  it("left to right: no bar, the tinted ring, and a focused current item keeps the focus ring", () => {
    expect(expanded.length).toBeGreaterThan(0);
    expect(roles).not.toMatch(/inset -?3px 0 0 var\(--mark\)/);
    for (const r of currentItem) expect(r.body, r.selector).not.toMatch(/outline\s*:/);
    // Open rail: the current item rings in the tint at rest, and its focused state draws both.
    expect(roles).toContain(
      '.sidebar .sidebar__menu-item[data-current="true"][data-focus-visible="true"] .sidebar__menu-item-content,',
    );
    // Folded rail: the same ring on the current icon, and the focus ring with it.
    expect(roles).toContain(
      '.sidebar[data-state="collapsed"] .sidebar__menu-item:is([data-current="true"], [data-holds-current="true"])[data-focus-visible="true"] .sidebar__menu-item-content,',
    );
    for (const group of [expanded, collapsed]) {
      const shadowed = group.filter((r) => /box-shadow\s*:/.test(r.body));
      expect(shadowed.length).toBeGreaterThan(0);
      const focused = shadowed.filter((r) => /data-focus-visible|:focus-visible/.test(r.selector));
      const resting = shadowed.filter((r) => !/data-focus-visible|:focus-visible/.test(r.selector));
      // Every ring at rest is the tint, never the dark mark; every focused one keeps the focus ring.
      for (const r of resting)
        expect(r.body, r.selector).toContain("box-shadow: inset 0 0 0 1px var(--lit-edge);");
      expect(focused.length).toBeGreaterThan(0);
      for (const r of focused)
        expect(r.body, r.selector).toContain(
          "box-shadow: inset 0 0 0 1px var(--lit-edge), 0 0 0 2px var(--focus);",
        );
    }
    expect(roles).not.toMatch(/\[data-current="true"\][^{]*\{[^}]*inset 0 0 0 1px var\(--mark\)/);
  });

  it("right to left: nothing flips, and the ring stays", () => {
    for (const r of currentItem) expect(r.selector).not.toContain(":dir(rtl)");
    expect(roles).not.toMatch(/\[data-current="true"\][^{]*:dir\(rtl\)[^{]*\{[^}]*box-shadow/);
  });
});
