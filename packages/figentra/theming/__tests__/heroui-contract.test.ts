import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

import { describe, expect, it } from "vitest";

import { EXTRA_COLOUR_NAMES, GLASS_VARIABLE_NAMES, TOKEN_NAMES } from "../src";

/*
 * Gate: the contract with HeroUI (apps/academorix/help/src/internal/standards/theming.md section 6; R1-38g).
 * HeroUI declares its source variables in `@heroui/styles/dist/themes/default/variables.css`: a
 * common block (`:root, :host`) and one block per mode, each with a "Calculated Colors" part that
 * HeroUI derives itself. Our generated assets/css/theme.css must
 *  1. set every colour source variable HeroUI declares, for light and for dark (an unset one falls
 *     back to HeroUI's own blue and white, a theme leak); and
 *  2. set no `--*` name that is neither HeroUI's nor one of our TOKEN_NAMES / OURS_EXTRAS.
 * The theming package does not depend on HeroUI: the file is found from `apps/academorix/console`.
 */

/**
 * Documented extras beyond TOKEN_NAMES that assets/css/theme.css may set: the row states and role colours
 * of semantic.ts (R1-38b), and the glass of the floating tier (GLASS, ui.md 5e). A new one goes
 * through apps/academorix/help/src/internal/standards/theming.md section 4 first.
 */
const OURS_EXTRAS: readonly string[] = [...EXTRA_COLOUR_NAMES, ...GLASS_VARIABLE_NAMES];

/**
 * HeroUI source variables that are not colours of the theme, so theme.css need not set them:
 * primitives HeroUI's own foregrounds point at, the scrollbar parts, shadows, and the layout
 * constants (the component layer and roles.css own radius, edge width, spacing and cursors).
 */
const NOT_A_THEME_COLOUR: ReadonlySet<string> = new Set([
  "white",
  "black",
  "snow",
  "eclipse",
  "spacing",
  "border-width",
  "field-border-width",
  "disabled-opacity",
  "ring-offset-width",
  "cursor-interactive",
  "cursor-disabled",
  "radius",
  "field-radius",
  "skeleton-animation",
  "tooltip-delay",
  "tooltip-close-delay",
  "scrollbar-thumb",
  "scrollbar-track",
  "scrollbar-gutter",
  "scrollbar-width",
  "scrollbar-color",
  "surface-shadow",
  "overlay-shadow",
  "field-shadow",
]);

const consoleRequire = createRequire(
  new URL("../../../../apps/academorix/console/package.json", import.meta.url),
);
const variablesPath = join(
  dirname(consoleRequire.resolve("@heroui/styles/package.json")),
  "dist/themes/default/variables.css",
);
const heroui = readFileSync(variablesPath, "utf8");
const ours = readFileSync(new URL("../assets/css/theme.css", import.meta.url), "utf8");

const names = (css: string) =>
  new Set([...css.matchAll(/^\s*--([a-z0-9-]+)\s*:/gm)].map((m) => m[1]!));

/** HeroUI's file cut into its common block and, per mode, the part before "Calculated Colors". */
function herouiSources() {
  const lightAt = heroui.indexOf("== Light Theme Variables ==");
  const darkAt = heroui.indexOf("== Dark Theme Variables ==");
  expect(lightAt, "light block marker").toBeGreaterThan(0);
  expect(darkAt, "dark block marker").toBeGreaterThan(lightAt);
  const calculated = (from: number) => {
    const at = heroui.indexOf("/* Calculated Colors */", from);
    expect(at, "Calculated Colors marker").toBeGreaterThan(from);
    return at;
  };
  const common = names(heroui.slice(0, lightAt));
  const light = names(heroui.slice(lightAt, calculated(lightAt)));
  const dark = names(heroui.slice(darkAt, calculated(darkAt)));
  const colours = (own: Set<string>) =>
    [...new Set([...common, ...own])].filter((n) => !NOT_A_THEME_COLOUR.has(n)).sort();
  return { light: colours(light), dark: colours(dark) };
}

/** Our theme.css cut into its light and dark blocks. */
function oursByMode() {
  const darkAt = ours.indexOf('[data-theme="dark"]');
  expect(darkAt, "dark block").toBeGreaterThan(0);
  return { light: names(ours.slice(0, darkAt)), dark: names(ours.slice(darkAt)) };
}

describe("contract with HeroUI source variables (theming.md section 6)", () => {
  const sources = herouiSources();
  const set = oursByMode();

  it("reads HeroUI's real variables file", () => {
    expect(variablesPath).toMatch(/@heroui\/styles\/dist\/themes\/default\/variables\.css$/);
    expect(sources.light.length).toBeGreaterThan(20);
    expect(sources.light).toContain("accent");
    expect(sources.dark).toContain("field-placeholder");
  });

  it.each(["light", "dark"] as const)(
    "theme.css sets every HeroUI source variable (%s)",
    (mode) => {
      const missing = sources[mode].filter((n) => !set[mode].has(n));
      expect(missing, `HeroUI source variables left unset in ${mode}`).toEqual([]);
    },
  );

  it("theme.css sets no name that is neither HeroUI's nor ours", () => {
    const known = new Set<string>([
      ...names(heroui),
      ...(TOKEN_NAMES as readonly string[]),
      ...OURS_EXTRAS,
    ]);
    const strangers = [...new Set([...set.light, ...set.dark])].filter((n) => !known.has(n)).sort();
    expect(strangers).toEqual([]);
  });
});
