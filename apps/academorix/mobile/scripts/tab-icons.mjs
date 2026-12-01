#!/usr/bin/env node
/**
 * Generates the native tab-bar icons (assets/tabs/*.png @1x/@2x/@3x) from the brand's
 * pictogram grammar: 24px grid, square caps, miter joins, 2px stroke. NativeTabs only takes
 * raster images (`Icon src`), rendered as iOS template images so the tab tint colours them.
 *
 * Glyphs: the five nav glyphs drawn in the Brand System's mobile mocks (Surfaces §14 c/d/e)
 * plus pictograms from @academorix/brand/pictograms. Selected = the same silhouette with its
 * closed shapes filled ("outline by default; the active state fills the same silhouette").
 * Shape flags: `fill` fills it when active; `cut` is knocked out of the fill when active (a
 * template image has one colour, so inner lines show as gaps); `activeOnly` is drawn only when
 * active (the filled part of a glyph that has no closed outline, e.g. a chart's area).
 *
 *   node apps/academorix/mobile/scripts/tab-icons.mjs      (needs rsvg-convert: `brew install librsvg`)
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync, rmSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// Structure Wave D: the hook adds the `academorix-source` condition, so the brand package resolves to
// its .ts source (not an unbuilt dist/). It must be registered before the import below is resolved.
import "../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs";

const { PICTOGRAMS } = await import("@academorix/brand/pictograms");

const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, "..", "src", "assets", "tabs");
mkdirSync(out, { recursive: true });

/** Nav glyphs from the brand mocks (flags: see the header). */
const NAV = {
  home: [{ tag: "polygon", points: "4,11 12,4 20,11 20,20 4,20", fill: true }],
  schedule: [
    { tag: "polygon", points: "4,5 20,5 20,20 4,20" },
    { tag: "polyline", points: "4,10 20,10" },
    { tag: "polygon", points: "4,5 20,5 20,10 4,10", fill: true, activeOnly: true },
  ],
  progress: [
    { tag: "polyline", points: "4,18 10,12 14,15 20,6" },
    { tag: "polygon", points: "4,18 10,12 14,15 20,6 20,20 4,20", fill: true, activeOnly: true },
  ],
  payments: [
    { tag: "polygon", points: "3,6 21,6 21,18 3,18" },
    { tag: "polyline", points: "3,10 21,10" },
    { tag: "polygon", points: "3,6 21,6 21,10 3,10", fill: true, activeOnly: true },
  ],
  person: [
    { tag: "polygon", points: "9,4 15,4 16,10 12,13 8,10", fill: true },
    { tag: "polyline", points: "4,21 6,15 18,15 20,21" },
  ],
  notes: [
    { tag: "path", d: "M5 3h10l4 4v14H5z", fill: true },
    { tag: "path", d: "M15 3v4h4M8.5 14l2.5 2.5 4.5-5", cut: true },
  ],
};

/** Pictograms used as tab icons; circles (heads) fill when active. */
const FROM_PICTOGRAMS = { roster: "programme-team", plans: "report" };

const glyphs = { ...NAV };
for (const [name, key] of Object.entries(FROM_PICTOGRAMS))
  glyphs[name] = PICTOGRAMS[key].map((s) => ({ ...s, fill: s.tag === "circle" }));
// "report" is three bar strokes: selected draws them as solid, wider bars.
glyphs.plans.push(
  ...[
    [5.5, 13, 7],
    [10.5, 8, 12],
    [15.5, 16, 4],
  ].map(([x, y, h]) => ({ tag: "rect", x, y, width: 3, height: h, fill: true, activeOnly: true })),
);

const el = ({ tag, fill: _fill, cut: _cut, activeOnly: _activeOnly, ...attrs }, extra = "") =>
  `<${tag} ${Object.entries(attrs)
    .map(([k, v]) => `${k}="${v}"`)
    .join(" ")}${extra}/>`;

function svg(shapes, active) {
  const style = `stroke-width="2" stroke-linecap="square" stroke-linejoin="miter"`;
  const shown = shapes.filter((s) => active || !s.activeOnly);
  const cuts = active ? shown.filter((s) => s.cut) : [];
  const body = shown
    .filter((s) => !cuts.includes(s))
    .map((s) => el(s, active && s.fill ? ' fill="#000"' : ""))
    .join("");
  const mask = cuts.length
    ? `<defs><mask id="cut" maskUnits="userSpaceOnUse" x="0" y="0" width="24" height="24"><rect width="24" height="24" fill="#fff"/><g fill="none" stroke="#000" ${style}>${cuts.map((s) => el(s)).join("")}</g></mask></defs>`
    : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="24" height="24">${mask}<g fill="none" stroke="#000" ${style}${cuts.length ? ' mask="url(#cut)"' : ""}>${body}</g></svg>`;
}

const tmp = mkdtempSync(join(tmpdir(), "tab-icons-"));
try {
  for (const [name, shapes] of Object.entries(glyphs)) {
    for (const active of [false, true]) {
      const file = active ? `${name}-active` : name;
      const src = join(tmp, `${file}.svg`);
      writeFileSync(src, svg(shapes, active));
      for (const scale of [1, 2, 3]) {
        const suffix = scale === 1 ? "" : `@${scale}x`;
        execFileSync("rsvg-convert", [
          "-w",
          String(24 * scale),
          "-h",
          String(24 * scale),
          "-o",
          join(out, `${file}${suffix}.png`),
          src,
        ]);
      }
    }
  }
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
console.log(`tab icons → ${out}`);
