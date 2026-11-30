import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

import { beforeAll, describe, expect, it } from "vitest";

import {
  HEROUI_PRO_RADIUS_RULES,
  HEROUI_RADIUS_RULES,
  type RadiusRole,
} from "../src/core/build/radius-role-map.plugin";
import { renderWebRolesFile } from "../src/core/build/theme-css.plugin";
import { AVATAR_RADIUS, RADIUS_ROLES } from "../src";
import { CONSOLE_FONT_STACKS, VETTED_FONTS } from "../src/testing/vetted-fonts";
import {
  installedStylesheets,
  isNeutralRadius,
  normaliseSelector,
  parseRules,
  radiusDeclarations,
  splitSelectors,
  tailwindNode,
} from "../src/testing/css-rules";

/*
 * cbc6fc6270:docs/plans/radius-and-field-unification.md 8.1: a probe of the built stylesheet. The console's
 * own pipeline is used (Tailwind 4 from `apps/academorix/console`, then its minifier): HeroUI, HeroUI Pro,
 * the theme, `roles.css` and `controls.css`, in the order `apps/academorix/console/src/styles/styles.css` imports them. The probe
 * reads what each part's corner ends up as (the last declaration in the components layer wins),
 * so a part the map missed, or a HeroUI rule that came after ours, shows up here.
 */

const at = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const consoleDir = at("../../../../apps/academorix/console/");
const consoleRequire = createRequire(`${consoleDir}package.json`);

/** The two calls of `@tailwindcss/node` the probe makes (the package is the console's, not ours). */
interface TailwindNode {
  compile(
    css: string,
    options: { base: string; onDependency(path: string): void },
  ): Promise<{ build(candidates: string[]): string }>;
  optimize(css: string, options: { minify: boolean }): { code: string };
}

const VALUE: Record<RadiusRole, string | null> = {
  mark: "var(--radius-mark)",
  control: "var(--radius)",
  surface: "var(--radius-surface-size)",
  pill: "var(--radius-pill)",
  avatar: AVATAR_RADIUS,
  field: null,
  shipped: null,
};

describe("assets/css/roles.css as written", () => {
  const roles = readFileSync(at("../assets/css/roles.css"), "utf8");

  it("is the generator's output", () => {
    expect(roles).toBe(renderWebRolesFile(VETTED_FONTS, CONSOLE_FONT_STACKS));
  });

  it("holds the tokens, the fold and the component layer, in that order", () => {
    const tokens = roles.indexOf("--radius-mark:");
    const fold = roles.indexOf("@theme inline {");
    const layer = roles.indexOf("@layer components {");
    expect(tokens).toBeGreaterThan(-1);
    expect(fold).toBeGreaterThan(tokens);
    expect(layer).toBeGreaterThan(fold);
    expect(roles.match(/@layer components \{/g)).toHaveLength(1);
    expect(roles.match(/@theme inline \{/g)).toHaveLength(1);
  });

  it("states the four roles", () => {
    expect(RADIUS_ROLES).toEqual({
      mark: "2px",
      control: "0.25rem",
      surface: "6px",
      pill: "9999px",
    });
    for (const [token, value] of [
      ["--radius-mark", "2px"],
      ["--radius", "0.25rem"],
      ["--radius-surface-size", "6px"],
      ["--radius-pill", "9999px"],
    ] as const)
      expect(roles).toContain(`  ${token}: ${value};`);
    expect(roles).toContain("--field-radius: var(--radius);");
  });

  it("uses no !important, no literal HeroUI multiplier and no doubled selector", () => {
    expect(roles).not.toMatch(/!important/);
    expect(roles).not.toMatch(/calc\(var\(--radius\) \*/);
    const layer = roles.slice(roles.indexOf("@layer components {"));
    for (const rule of parseRules(layer)) {
      for (const selector of splitSelectors(rule.selector)) {
        // The doubled-class form (`.x.x`) the plan rules out, except radio and switch (not needed
        // either: the map lists HeroUI's own size selectors).
        expect(selector, selector).not.toMatch(/(\.[\w-]+)\1(?![\w-])/);
      }
    }
  });
});

// The compile needs the console's own pipeline: HeroUI, licensed HeroUI Pro and Tailwind. A
// checkout without one of them skips this half and names the file; with all three it runs.
const sheets = installedStylesheets();
const tailwind = tailwindNode();
const probeMissing = !sheets.heroui.ok
  ? sheets.heroui.missing
  : !sheets.pro.ok
    ? sheets.pro.missing
    : !tailwind.ok
      ? tailwind.missing
      : null;
if (probeMissing)
  console.warn(`roles-probe: built-stylesheet probe skipped, not installed: ${probeMissing}`);

describe("the built stylesheet (skips when HeroUI Pro or @tailwindcss/node is not installed; the warning names the file)", () => {
  let final: Map<string, string>;
  let utilities: string;
  let rootVars: string;

  beforeAll(async () => {
    if (probeMissing !== null) return;
    const { compile, optimize } = createRequire(consoleRequire.resolve("@tailwindcss/vite"))(
      "@tailwindcss/node",
    ) as TailwindNode;
    const compiler = await compile(
      [
        '@import "tailwindcss";',
        '@import "@heroui/styles";',
        '@import "@heroui-pro/react/css";',
        '@import "@academorix/theming/theme.css";',
        '@import "@academorix/theming/roles.css";',
        '@import "@academorix/theming/controls.css";',
        '@import "@academorix/theming/controls-rows.css";',
      ].join("\n"),
      { base: `${consoleDir}src`, onDependency() {} },
    );
    const built = optimize(
      compiler.build([
        "rounded-control",
        "rounded-surface",
        "rounded-t-surface",
        "rounded-md",
        "rounded-3xl",
        "rounded-full",
      ]),
      { minify: true },
    ).code;
    const rules = parseRules(built);
    final = new Map();
    for (const d of radiusDeclarations(rules))
      if (d.context.join(" ") === "@layer components")
        final.set(`${normaliseSelector(d.selector)}|${d.corner}`, d.value);
    utilities = rules
      .filter((r) => r.context.join(" ") === "@layer utilities")
      .map((r) => `${r.selector}{${r.body}}`)
      .join("\n");
    rootVars = rules
      .filter((r) => r.selector.includes(":root"))
      .map((r) => r.body)
      .join(";");
  }, 60_000);

  it.skipIf(probeMissing !== null)(
    ".button resolves to the control token, .card to the surface token, .chip to the pill",
    () => {
      expect(final.get(".button|radius")).toBe("var(--radius)");
      expect(final.get(".card|radius")).toBe("var(--radius-surface-size)");
      expect(final.get(".chip|radius")).toBe("var(--radius-pill)");
      expect(final.get(".checkbox__control|radius")).toBe("var(--radius-mark)");
      expect(final.get(".avatar|radius")).toBe(AVATAR_RADIUS);
      expect(final.get(".sidebar__menu-item-content|radius")).toBe("var(--radius)");
      expect(final.get(".kpi|radius")).toBe("var(--radius-surface-size)");
    },
  );

  it.skipIf(probeMissing !== null)("every part in the map ends up with its role's corner", () => {
    const wrong: string[] = [];
    for (const [role, corners, selector] of [...HEROUI_RADIUS_RULES, ...HEROUI_PRO_RADIUS_RULES]) {
      const want = VALUE[role];
      if (!want) continue;
      for (const corner of corners.split(" ")) {
        const got = final.get(`${normaliseSelector(selector)}|${corner}`);
        if (got !== want) wrong.push(`${selector} ${corner}: ${role} wants ${want}, got ${got}`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it.skipIf(probeMissing !== null)(
    "no corner is left as HeroUI baked it, except the parts the map names (field, shipped)",
    () => {
      const named = new Set(
        [...HEROUI_RADIUS_RULES, ...HEROUI_PRO_RADIUS_RULES]
          .filter(([role]) => role === "field" || role === "shipped")
          .map(([, , selector]) => normaliseSelector(selector)),
      );
      const baked = [...final].filter(
        ([key, value]) =>
          !isNeutralRadius(value) &&
          !named.has(key.split("|")[0]!) &&
          /calc\(var\(--radius\) \*|min\(32px|var\(--radius-(xs|sm|md|lg|xl|2xl|3xl|4xl|full)\b/.test(
            value,
          ),
      );
      expect(baked.map(([k, v]) => `${k} = ${v}`)).toEqual([]);
      // The field parts take the corner from the token, which is the control radius.
      const fieldValues = [...final]
        .filter(
          ([key, value]) => named.has(key.split("|")[0]!) && value.startsWith("var(--field-radius"),
        )
        .map(([, value]) => value);
      expect(fieldValues.length).toBeGreaterThan(0);
      expect(fieldValues.every((v) => v.includes("calc(var(--radius) * 1.5)"))).toBe(true);
    },
  );

  it.skipIf(probeMissing !== null)(
    "the screen utilities exist and the steps fold onto the roles",
    () => {
      // The minifier merges equal rules, so look at the selector list a value belongs to.
      const bodyOf = (cls: string) =>
        new RegExp(`(?:^|\\n)[^{}]*\\.${cls}[,{][^}]*?border-radius:([^;}]+)`).exec(utilities)?.[1];
      expect(bodyOf("rounded-control")).toBe("var(--radius)");
      expect(bodyOf("rounded-surface")).toBe("var(--radius-surface-size)");
      expect(bodyOf("rounded-md")).toBe("var(--radius-surface-size)");
      expect(bodyOf("rounded-3xl")).toBe("var(--radius-surface-size)");
      // HeroUI's own `min(32px, var(--radius-3xl))` reads the folded value too.
      expect(rootVars).toContain("--radius-3xl:var(--radius-surface-size)");
    },
  );
});
