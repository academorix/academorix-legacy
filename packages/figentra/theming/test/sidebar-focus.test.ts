import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

/*
 * Lead verdict K1: the console's bar on the current sidebar item outranks HeroUI Pro's keyboard
 * focus ring on that item. The generated roles.css must keep the bar AND add the ring there,
 * in both directions.
 */
const roles = readFileSync(new URL("../css/roles.css", import.meta.url), "utf8");

describe("the current sidebar item keeps a visible keyboard focus ring (K1)", () => {
  it("left to right: bar and ring together when focus is visible", () => {
    expect(roles).toContain(
      '.sidebar .sidebar__menu-item[data-current="true"][data-focus-visible="true"] .sidebar__menu-item-content,',
    );
    expect(roles).toContain("box-shadow: inset 3px 0 0 var(--mark), 0 0 0 2px var(--focus);");
  });

  it("right to left: the bar flips and the ring stays", () => {
    expect(roles).toContain("box-shadow: inset -3px 0 0 var(--mark), 0 0 0 2px var(--focus);");
  });
});
