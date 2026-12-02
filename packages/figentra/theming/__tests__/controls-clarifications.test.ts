import { existsSync, readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

/*
 * The lead's clarifications to the C look (UI-STANDARD-NOTICE.md, "Lead's clarifications", 17 to 18
 * Nov 2026) as they apply to assets/css/controls.css, the web layer. L1 (no ledge in the native app) is
 * native.css's: this file is web only and keeps the ledge at every width.
 */
// The C look is one file split in two (controls.css, then controls-rows.css): read as one. The
// rows half arrives in a later theme piece, so it is read only where it exists (a piece's test
// reads the files on its own tip).
const css = ["../assets/css/controls.css", "../assets/css/controls-rows.css"]
  .map((f) => new URL(f, import.meta.url))
  .filter((u) => existsSync(u))
  .map((u) => readFileSync(u, "utf8"))
  .join("\n");
const native = readFileSync(new URL("../assets/css/native.css", import.meta.url), "utf8");
const rules = css.replace(/\/\*[\s\S]*?\*\//g, "");

describe("controls.css follows L1 to L13", () => {
  it("L1: the web keeps the ledge at every width; the native theme has none", () => {
    // No width query takes the ledge away (the phone-width block sets 44 px targets only).
    for (const m of rules.matchAll(/@media \([^)]*width[^{]*\{([\s\S]*?)\n  \}/g))
      expect(m[1]).not.toMatch(/--ledge|translateY/);
    expect(native).not.toMatch(/--ledge/);
  });

  it("L18: the key's ledge sits inside its height, so it shares one outer box with its flat neighbour", () => {
    const key = rules.match(/\.button--primary,\s*\.button--danger \{([\s\S]*?)\n  \}/);
    expect(key, "one rule draws both keys").toBeTruthy();
    // The ledge is the key's own bottom border (inside the fixed height), the keyline is inset.
    expect(key![1]).toMatch(/border-width: 0 0 var\(--ledge\) 0;/);
    expect(key![1]).toMatch(/background-clip: padding-box;/);
    expect(key![1]).toMatch(/--tw-shadow: inset 0 0 0 1\.5px var\(--key-ledge\);/);
    // Nothing draws outside the box: no offset ledge shadow, no travel by transform.
    expect(rules).not.toMatch(/0 var\(--ledge\) 0 1\.5px/);
    expect(rules).not.toMatch(/translateY\(var\(--ledge\)\)/);
    // Pressed, the face travels down into the space: the ledge becomes a clear top border.
    expect(rules).toMatch(/\[data-pending="true"\]\)\s*\{\s*border-width: var\(--ledge\) 0 0 0;/);
  });

  it("L2: no key on a row's own actions, but a form or panel opened in a row keeps its key", () => {
    expect(rules).toMatch(
      /\.button--primary:not\(:is\(\.table__cell, \[role="gridcell"\], td\) :is\(form, \[role="dialog"\]\) \*\)/,
    );
  });

  it("L5: the tab list has no inline padding, so the lit block lines up with the content", () => {
    expect(rules).toMatch(/\.tabs__list \{\s*padding-inline: 0;/);
  });

  it("L6: no recipe sets a font family, so Arabic screens keep the Arabic font", () => {
    expect(rules).not.toMatch(/font-family|(^|[\s;{])font:/m);
  });

  it("L9: no line between unchosen segments", () => {
    expect(rules).toMatch(/\.segment__separator \{\s*opacity: 0;/);
  });
});

describe("the library's press scale stays off (lead, wave 9)", () => {
  it("a pressed button or toggle does not shrink: transform none on :active and data-pressed", () => {
    const pressed = [
      ...rules.matchAll(/([^{}]+):is\(:active, \[data-pressed="true"\]\)\s*\{([^}]*)\}/g),
    ];
    const stops = pressed.filter(([, , body]) => /transform:\s*none/.test(body!));
    expect(stops.some(([sel]) => /\.button--secondary/.test(sel!))).toBe(true);
    expect(stops.some(([sel]) => /\.toggle-button/.test(sel!))).toBe(true);
  });
});
