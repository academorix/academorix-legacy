import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { installedStylesheets } from "../src/testing/css-rules";

/*
 * assets/css/controls.css (the C look, rules C1 to C10) styles the library's own parts and states. Every
 * class and `data-` state it names must exist in the installed HeroUI or HeroUI Pro stylesheet, so
 * a library upgrade that renames a part fails here instead of silently dropping the look
 * (c-lists/console-revamp-theme-layer.md item 30a).
 */

// The C look is one file split in two (controls.css, then controls-rows.css): read as one.
const controls = ["../assets/css/controls.css", "../assets/css/controls-rows.css"]
  .map((f) => readFileSync(new URL(f, import.meta.url), "utf8"))
  .join("\n")
  .replace(/\/\*[\s\S]*?\*\//g, "");

/** Theme selectors and plain HTML, not library parts. */
const NOT_LIBRARY = new Set(["light", "dark"]);

const classes = [
  ...new Set([...controls.matchAll(/\.([a-z][a-z0-9-]*(?:__[a-z0-9-]+)?)/g)].map((m) => m[1]!)),
]
  .filter((c) => !NOT_LIBRARY.has(c))
  // A number such as `0.5rem` or `1.5px` is not a class.
  .filter((c) => !/^\d/.test(c));

const states = [...new Set([...controls.matchAll(/\[(data-[a-z-]+)/g)].map((m) => m[1]!))];

describe("controls.css names only the library's own parts and states", () => {
  const { heroui, pro } = installedStylesheets();
  const library = [heroui.ok ? heroui.sheet.css : "", pro.ok ? pro.sheet.css : ""].join("\n");

  it.skipIf(!heroui.ok || !pro.ok)("every class it styles exists in HeroUI or HeroUI Pro", () => {
    const missing = classes.filter((c) => !new RegExp(`\\.${c}(?![a-z0-9_-])`).test(library));
    expect(missing).toEqual([]);
  });

  it.skipIf(!heroui.ok || !pro.ok)(
    "every data- state it reads exists in HeroUI or HeroUI Pro",
    () => {
      const missing = states.filter((s) => !library.includes(`[${s}`));
      expect(missing).toEqual([]);
    },
  );

  it("names some parts (the file was read)", () => {
    expect(classes.length).toBeGreaterThan(20);
    expect(states.length).toBeGreaterThan(3);
  });
});

describe("controls.css in forced-colors mode", () => {
  const css = controls;
  it("redraws the shadow edges as outlines, since the browser drops box-shadow", () => {
    const block = css.slice(css.indexOf("@media (forced-colors: active)"));
    expect(block).toContain("outline: 1px solid ButtonBorder");
    for (const part of [
      ".button--secondary",
      ".segment",
      ".toggle-button-group",
      ".switch__control",
    ])
      expect(block).toContain(part);
    expect(block).toContain("Highlight");
  });
});
