import { describe, expect, it } from "vitest";

import {
  HEROUI_PRO_RADIUS_RULES,
  HEROUI_RADIUS_RULES,
  type RoleRule,
} from "../src/core/build/radius-role-map.plugin";
import {
  installedStylesheets,
  isNeutralRadius,
  normaliseSelector,
  parseRules,
  radiusDeclarations,
  versionOf,
} from "../src/testing/css-rules";

/*
 * cbc6fc6270:docs/plans/radius-and-field-unification.md 3.5: the role map is checked against the installed
 * stylesheets. A HeroUI or Pro upgrade that adds a part which sets a corner stops here, not in a
 * review, and a selector that HeroUI removed stops here too.
 */

const sheets = installedStylesheets();

/** The map's (selector, corners) pairs and the stylesheet's, both as `selector|corner`. */
const keysOfMap = (map: readonly RoleRule[]) =>
  new Set(
    map.flatMap(([, corners, selector]) =>
      corners.split(" ").map((c) => `${normaliseSelector(selector)}|${c}`),
    ),
  );

function settingRadius(css: string) {
  return radiusDeclarations(parseRules(css))
    .filter((d) => d.context.join(" ") === "@layer components" && !isNeutralRadius(d.value))
    .map((d) => `${normaliseSelector(d.selector)}|${d.corner}`);
}

describe("every selector that sets a corner has a role", () => {
  // HeroUI Pro is licensed and comes from a private registry: without it, the title says which
  // file is missing and that half skips. With it installed the half runs.
  const cases = (
    [
      ["@heroui/styles", sheets.heroui, HEROUI_RADIUS_RULES],
      ["@heroui-pro/react", sheets.pro, HEROUI_PRO_RADIUS_RULES],
    ] as const
  ).map(([name, found, map]) => {
    if (!found.ok)
      console.warn(`radius-role-map: ${name} half skipped, not installed: ${found.missing}`);
    return {
      title: found.ok
        ? `${name} ${versionOf(name)}`
        : `${name} (skipped, not installed: ${found.missing})`,
      css: found.ok ? found.sheet.css : "",
      installed: found.ok,
      map,
    };
  });

  describe.each(cases)("$title", ({ css, installed, map }) => {
    it.skipIf(!installed)("nothing sets a corner outside the map", () => {
      const known = keysOfMap(map);
      const absent = [...new Set(settingRadius(css))].filter((k) => !known.has(k));
      expect(
        absent,
        `add these to src/core/build/radius-role-map.plugin.ts:\n${absent.join("\n")}`,
      ).toEqual([]);
    });

    it.skipIf(!installed)("the map holds no selector the stylesheet no longer has", () => {
      const present = new Set(settingRadius(css));
      const stale = [...keysOfMap(map)].filter((k) => !present.has(k));
      expect(
        stale,
        `remove these from src/core/build/radius-role-map.plugin.ts:\n${stale.join("\n")}`,
      ).toEqual([]);
    });
  });

  it("each rule names a known role and non-empty corners", () => {
    for (const [role, corners, selector] of [...HEROUI_RADIUS_RULES, ...HEROUI_PRO_RADIUS_RULES]) {
      expect(
        ["mark", "control", "surface", "pill", "avatar", "field", "shipped"],
        selector,
      ).toContain(role);
      expect(corners.length, selector).toBeGreaterThan(0);
    }
  });
});
