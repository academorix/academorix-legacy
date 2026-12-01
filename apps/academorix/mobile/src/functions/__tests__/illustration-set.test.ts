/**
 * The illustration files in `@academorix/brand` (`illustrations.css`, `assets/illustrations/*.svg`,
 * `docs/generated/illustrations.html`) are drawn here from `illustrations.ts`, the set's only
 * source, so they can never drift from what the apps draw. To redraw after a change:
 *
 *   UPDATE_ILLUSTRATION_SET=1 pnpm --filter @academorix/mobile exec vitest run lib/illustration-set
 *
 * It lives in this package for the same reason as `default-avatar-set.test.ts`: the brand
 * package has no test runner of its own and this one already depends on it.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  ILLUSTRATION_ART,
  ILLUSTRATION_MOTIF,
  ILLUSTRATION_NAMES,
  ILLUSTRATION_TOKENS,
  illustrationColours,
  illustrationShapes,
  illustrationSvg,
  type IllustrationShape,
  type IllustrationTheme,
  type IllustrationToken,
} from "@academorix/brand/illustrations";
import { ILLUSTRATIONS } from "@academorix/brand/pictograms";
import { describe, expect, it } from "vitest";

const BRAND = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "..",
  "..",
  "..",
  "..",
  "packages",
  "academorix",
  "brand",
);
const SET_DIR = join(BRAND, "assets/illustrations");
const SHEET = join(BRAND, "assets/docs/generated/illustrations.html");
const TOKENS_CSS = join(BRAND, "assets/css/illustrations.css");
const UPDATE = process.env.UPDATE_ILLUSTRATION_SET === "1";

const THEMES = ["light", "dark"] as const;
const TOKEN_ORDER: readonly IllustrationToken[] = [
  "panel",
  "primary",
  "shade-1",
  "shade-2",
  "backdrop",
  "cutout",
];

function tokensCss(): string {
  const block = (theme: IllustrationTheme) =>
    TOKEN_ORDER.map((t) => `  --illustration-${t}: ${ILLUSTRATION_TOKENS[theme][t].css};`).join(
      "\n",
    );
  return `/*
 * Academorix illustration tokens (apps/academorix/docs/src/internal/standards/ui.md, "Illustrations"). Generated from
 * illustrations.ts by apps/academorix/mobile/src/functions/__tests__/illustration-set.test.ts; do not edit by hand. Import after
 * tokens.css. Light: ink shapes on a pale lime panel. Dark: brand lime on near-black. These are
 * brand colours: an academy's accent never replaces them.
 */
:root,
.light,
[data-theme="light"] {
${block("light")}
}

.dark,
[data-theme="dark"] {
${block("dark")}
}
`;
}

const SIZES = [280, 160, 120] as const;

function contactSheet(): string {
  const cell = (name: (typeof ILLUSTRATION_NAMES)[number], theme: IllustrationTheme, o: object) =>
    illustrationSvg(name, { colours: illustrationColours(theme), ...o });
  const card = (name: (typeof ILLUSTRATION_NAMES)[number], theme: IllustrationTheme) =>
    `<figure><div class="row">${SIZES.map(
      (w) => `<span class="panel">${cell(name, theme, { width: w })}</span>`,
    ).join(
      "",
    )}<span class="bare">${cell(name, theme, { width: 120 })}</span><span class="panel">${cell(
      name,
      theme,
      { width: 120, mirrored: true },
    )}</span></div><figcaption><b>${name}</b> ${ILLUSTRATION_ART[name].label}</figcaption></figure>`;
  const swatches = (theme: IllustrationTheme) =>
    TOKEN_ORDER.map(
      (t) =>
        `<li><i style="background:${ILLUSTRATION_TOKENS[theme][t].value}"></i><code>--illustration-${t}</code> ${ILLUSTRATION_TOKENS[theme][t].css}</li>`,
    ).join("");
  const section = (theme: IllustrationTheme) => `<section class="${theme}">
<h2>${theme === "light" ? "Light: ink on a pale lime panel" : "Dark: brand lime on near-black"}</h2>
<ul class="tokens">${swatches(theme)}</ul>
<p class="legend">Each row: on its panel at 280, 160 and 120 px wide · on the page surface at 120 px · mirrored for right-to-left at 120 px.</p>
${ILLUSTRATION_NAMES.map((n) => card(n, theme)).join("\n")}
</section>`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Academorix illustrations</title>
<style>
body{margin:0;font:14px/1.4 Barlow,system-ui,sans-serif}
section{padding:24px 32px}
.light{background:#fafbf7;color:#151711;--panel:${ILLUSTRATION_TOKENS.light.panel.value};--border:#d3d5cf}
.dark{background:#090b08;color:#f5f5f4;--panel:${ILLUSTRATION_TOKENS.dark.panel.value};--border:#373835}
h1{margin:0;padding:24px 32px 0;font-size:22px}
p{margin:4px 32px 0;max-width:80ch}
h2{margin:0 0 12px;font-size:18px}
section p{margin:0 0 20px;opacity:.7}
.tokens{list-style:none;margin:0 0 12px;padding:0;display:flex;flex-wrap:wrap;gap:8px 24px;font-size:12px}
.tokens i{display:inline-block;width:14px;height:14px;margin-inline-end:6px;vertical-align:-2px;box-shadow:0 0 0 1px var(--border)}
figure{margin:0 0 20px}
.row{display:flex;flex-wrap:wrap;align-items:flex-end;gap:16px}
.panel,.bare{display:inline-block;border-radius:8px}
.panel{background:var(--panel)}
.bare{box-shadow:0 0 0 1px var(--border)}
svg{display:block}
figcaption{margin-top:6px;font-size:12px;opacity:.8}
figcaption b{margin-inline-end:8px;opacity:1}
</style>
</head>
<body>
<h1>Academorix illustrations</h1>
<p>Generated from <code>@academorix/brand/illustrations</code> by <code>apps/academorix/mobile/src/functions/__tests__/illustration-set.test.ts</code>. Do not edit by hand. ${ILLUSTRATION_NAMES.length} illustrations: solid filled shapes, a forward lean of 10°, one slanted-bar motif, one object each. Rule: <code>apps/academorix/docs/src/internal/standards/ui.md</code>, "Illustrations".</p>
${section("light")}
${section("dark")}
</body>
</html>
`;
}

function files(): Map<string, string> {
  const out = new Map<string, string>();
  for (const name of ILLUSTRATION_NAMES)
    for (const theme of THEMES)
      out.set(
        join(SET_DIR, `${name}-${theme}.svg`),
        `${illustrationSvg(name, {
          colours: illustrationColours(theme),
          panel: true,
          width: 280,
          label: `Illustration: ${ILLUSTRATION_ART[name].label}`,
        })}\n`,
      );
  out.set(SHEET, contactSheet());
  out.set(TOKENS_CSS, tokensCss());
  return out;
}

const num = (v: string | number | undefined) => Number(v ?? 0);

/** A filled rect or circle's box; null for shapes whose box needs path maths. */
function box(s: IllustrationShape): [number, number, number, number] | null {
  const a = s.attrs;
  if (a.transform) return null;
  if (s.tag === "rect")
    return [num(a.x), num(a.y), num(a.x) + num(a.width), num(a.y) + num(a.height)];
  if (s.tag === "circle")
    return [num(a.cx) - num(a.r), num(a.cy) - num(a.r), num(a.cx) + num(a.r), num(a.cy) + num(a.r)];
  return null;
}

describe("illustration set in @academorix/brand", () => {
  it("draws every illustration from filled forms and thick cut-outs only", () => {
    for (const name of ILLUSTRATION_NAMES) {
      const { shapes, label } = ILLUSTRATION_ART[name];
      expect(label.length, name).toBeGreaterThan(3);
      expect(shapes.length, name).toBeGreaterThan(0);
      expect(shapes[0]?.tone === "cutout", `${name} starts with a cut-out`).toBe(false);
      const all: readonly IllustrationShape[] = shapes;
      // The backdrop tone belongs to the motif; a cut is always the cut-out colour, 10–16 wide.
      expect(
        all.filter((s) => s.tone === "backdrop"),
        name,
      ).toEqual([]);
      const cuts = all.filter((s) => s.cut !== undefined);
      expect(
        cuts.filter((s) => s.tone !== "cutout"),
        name,
      ).toEqual([]);
      expect(
        cuts.filter((s) => (s.cut ?? 0) < 10 || (s.cut ?? 0) > 16),
        name,
      ).toEqual([]);
    }
  });

  it("keeps the object clear of the speed bars and inside the object area", () => {
    for (const name of ILLUSTRATION_NAMES)
      for (const s of ILLUSTRATION_ART[name].shapes as readonly IllustrationShape[]) {
        const b = box(s);
        if (!b) continue;
        expect(b[0], `${name} left`).toBeGreaterThanOrEqual(78);
        expect(b[2], `${name} right`).toBeLessThanOrEqual(206);
        expect(b[1], `${name} top`).toBeGreaterThanOrEqual(43);
        expect(b[3], `${name} bottom`).toBeLessThanOrEqual(206);
      }
  });

  it("draws the two boots as separate parts a screen can repaint in a tone of the set", () => {
    const shapes: readonly IllustrationShape[] = ILLUSTRATION_ART["perf-boots"].shapes;
    expect(new Set(shapes.map((s) => s.part))).toEqual(new Set(["left", "right"]));
    const others = ILLUSTRATION_NAMES.filter((n) => n !== "perf-boots").flatMap(
      (n): readonly IllustrationShape[] => ILLUSTRATION_ART[n].shapes,
    );
    expect(others.filter((s) => s.part !== undefined)).toEqual([]);

    const repainted = illustrationShapes("perf-boots", { right: "shade-2" });
    const fills = (part: string) =>
      repainted.filter((s) => s.part === part && s.tone !== "cutout").map((s) => s.tone);
    expect(new Set(fills("right"))).toEqual(new Set(["shade-2"]));
    expect(new Set(fills("left"))).toEqual(new Set(["primary"]));
    expect(repainted.filter((s) => s.cut).every((s) => s.tone === "cutout")).toBe(true);
    const colours = illustrationColours("dark");
    const svg = illustrationSvg("perf-boots", { colours, parts: { right: "shade-2" } });
    expect(svg).toContain(`fill="${colours["shade-2"]}"`);
  });

  it("shares one motif: four backdrop bars and three speed bars of unequal length", () => {
    expect(ILLUSTRATION_MOTIF.filter((s) => s.tone === "backdrop")).toHaveLength(4);
    const speed = ILLUSTRATION_MOTIF.filter((s) => s.tone !== "backdrop");
    expect(speed).toHaveLength(3);
    expect(new Set(speed.map((s) => s.attrs.width)).size).toBe(3);
  });

  it("uses only the illustration tokens: no gradient, filter, image or text", () => {
    for (const theme of THEMES) {
      const palette = new Set(Object.values(illustrationColours(theme)));
      for (const [path, svg] of files()) {
        if (!path.endsWith(`-${theme}.svg`)) continue;
        for (const hex of svg.match(/#[0-9A-Fa-f]{6}\b/g) ?? [])
          expect(palette, path).toContain(hex);
        expect(svg, path).not.toMatch(/gradient|filter|<image|<text|href=/i);
        expect(svg, path).toContain("skewX(-10)");
      }
    }
  });

  it("keeps every name the mobile app had, as token-driven markup", () => {
    for (const name of ILLUSTRATION_NAMES) {
      expect(ILLUSTRATIONS[name], name).toContain("var(--illustration-primary)");
      expect(ILLUSTRATIONS[name], name).not.toMatch(/#[0-9A-Fa-f]{3,8}\b/);
    }
    expect(ILLUSTRATIONS["app-icon"]).toContain("Academorix app icon");
  });

  it("matches the files in the brand package", () => {
    const want = files();
    if (UPDATE) {
      mkdirSync(SET_DIR, { recursive: true });
      mkdirSync(dirname(SHEET), { recursive: true });
      for (const [path, body] of want) writeFileSync(path, body);
    }
    for (const [path, body] of want) {
      expect(existsSync(path), path).toBe(true);
      expect(readFileSync(path, "utf8"), path).toBe(body);
    }
    const onDisk = readdirSync(SET_DIR).map((f) => join(SET_DIR, f));
    expect(onDisk.sort()).toEqual([...want.keys()].filter((p) => p.startsWith(SET_DIR)).sort());
  });
});
