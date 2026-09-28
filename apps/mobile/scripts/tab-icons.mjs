#!/usr/bin/env node
/**
 * Generates the native tab-bar icons (assets/tabs/*.png @1x/@2x/@3x) from the brand's
 * pictogram grammar: 24px grid, square caps, miter joins, 2px stroke. NativeTabs only takes
 * raster images (`Icon src`), rendered as iOS template images so the tab tint colours them.
 *
 * Glyphs: the five nav glyphs drawn in the Brand System's mobile mocks (Surfaces §14 c/d/e)
 * plus pictograms from @academorix/brand/pictograms. Selected = the same silhouette with its
 * closed shapes filled ("outline by default; the active state fills the same silhouette").
 *
 *   node apps/mobile/scripts/tab-icons.mjs      (needs rsvg-convert: `brew install librsvg`)
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync, rmSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { PICTOGRAMS } from "../../../packages/brand/pictograms.ts";

const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, "..", "assets", "tabs");
mkdirSync(out, { recursive: true });

/** Nav glyphs from the brand mocks; `fill: true` marks a closed shape filled when active. */
const NAV = {
  home: [{ tag: "polygon", points: "4,11 12,4 20,11 20,20 4,20", fill: true }],
  schedule: [
    { tag: "polygon", points: "4,5 20,5 20,20 4,20" },
    { tag: "polyline", points: "4,10 20,10" },
  ],
  progress: [{ tag: "polyline", points: "4,18 10,12 14,15 20,6" }],
  payments: [
    { tag: "polygon", points: "3,6 21,6 21,18 3,18" },
    { tag: "polyline", points: "3,10 21,10" },
  ],
  person: [
    { tag: "polygon", points: "9,4 15,4 16,10 12,13 8,10", fill: true },
    { tag: "polyline", points: "4,21 6,15 18,15 20,21" },
  ],
  notes: [{ tag: "path", d: "M5 3h10l4 4v14H5zM15 3v4h4M8.5 14l2.5 2.5 4.5-5" }],
};

/** Pictograms used as tab icons; circles (heads) fill when active. */
const FROM_PICTOGRAMS = { roster: "programme-team", plans: "report" };

const glyphs = { ...NAV };
for (const [name, key] of Object.entries(FROM_PICTOGRAMS))
  glyphs[name] = PICTOGRAMS[key].map((s) => ({ ...s, fill: s.tag === "circle" }));

function svg(shapes, active) {
  const body = shapes
    .map(({ tag, fill, ...attrs }) => {
      const a = Object.entries(attrs)
        .map(([k, v]) => `${k}="${v}"`)
        .join(" ");
      return `<${tag} ${a}${active && fill ? ' fill="#000"' : ""}/>`;
    })
    .join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="24" height="24"><g fill="none" stroke="#000" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter">${body}</g></svg>`;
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
