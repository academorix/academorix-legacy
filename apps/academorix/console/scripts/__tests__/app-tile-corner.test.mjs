#!/usr/bin/env node
/*
 * The app tile corner (ACA-2606; apps/academorix/docs/src/internal/standards/ui.md "Radius roles", the app tile role): one corner
 * outside the four roles, `--radius-app-tile` (22.5 % of the tile, the boards' squircle). The console
 * writes it only as `rounded-app-tile`, declared once in `src/styles.css` from the brand token, and
 * only inside its tile component (`DrawerAppTile`); the install drawer's head uses that component in
 * place of the 6 px surface corner. The corner ratchet leaves the bare class uncounted
 * (radius-codemod.mjs), so this test is what keeps it on the tile.
 *   node --test scripts/app-tile-corner.test.mjs
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

import { countCorners, isOtherCorner, mapCorner } from "../radius-codemod.mjs";

const SRC = new URL("../../src/", import.meta.url);
const TILE = "components/dashboard/apps/app-tile.tsx";
const DRAWER = "components/dashboard/apps/install-drawer.tsx";
const read = (rel) => readFileSync(new URL(rel, SRC), "utf8");

/** Every `.ts` / `.tsx` source under `src`, tests and declarations left out, relative and with `/`. */
const sources = () =>
  readdirSync(SRC, { recursive: true })
    .map((f) => String(f).replaceAll("\\", "/"))
    .filter(
      (f) =>
        /\.tsx?$/.test(f) &&
        !/\.test\.tsx?$/.test(f) &&
        !f.endsWith(".d.ts") &&
        !f.split("/").includes("node_modules"),
    );

test("only the app tile component writes rounded-app-tile", () => {
  const writers = sources().filter((f) => /(?<![\w-])rounded-app-tile(?![\w-])/.test(read(f)));
  assert.deepEqual(writers, [TILE]);
});

test("styles.css declares rounded-app-tile once, from the brand token", () => {
  const css = read("styles.css");
  const decl = css.match(/@utility rounded-app-tile \{([^}]*)\}/g) ?? [];
  assert.equal(decl.length, 1, "one @utility rounded-app-tile");
  assert.match(decl[0] ?? "", /border-radius:\s*var\(--radius-app-tile\);/);
  // The token itself comes from the brand file the console imports, never a value typed here.
  assert.match(css, /@import "@academorix\/brand\/tokens\.css";/);
  assert.doesNotMatch(css, /--radius-app-tile\s*:/);
});

test("the brand token is the boards' squircle, 22.5 % of the tile", () => {
  const tokens = readFileSync(
    new URL("../../../../../packages/academorix/brand/assets/css/tokens.css", import.meta.url),
    "utf8",
  );
  assert.match(tokens, /--radius-app-tile:\s*22\.5%;/);
});

test("the tile takes the app tile corner, not the surface corner, and is decorative", () => {
  const src = read(TILE);
  assert.match(src, /export function DrawerAppTile\(/);
  assert.match(src, /className="[^"]*\brounded-app-tile\b[^"]*"/);
  assert.doesNotMatch(src, /\brounded-(?:surface|control|full)\b/);
  assert.match(src, /aria-hidden/);
  // The illustration panel in its dark form in both themes, the glyph in the illustration primary.
  assert.match(
    src,
    /className="dark [^"]*bg-\(--illustration-panel\)[^"]*text-\(--illustration-primary\)/,
  );
});

test("the install drawer's head draws its tile through DrawerAppTile", () => {
  const src = read(DRAWER);
  assert.match(src, /import \{ DrawerAppTile \} from "\.\/app-tile";/);
  assert.match(src, /<DrawerAppTile icon=\{CategoryIcon\} \/>/);
  // No hand-drawn tile left in the drawer: the panel and the corner live in the component.
  assert.doesNotMatch(src, /--illustration-panel/);
  assert.doesNotMatch(src, /rounded-app-tile/);
});

test("the ratchet keeps the bare class and counts any other form of it", () => {
  assert.equal(isOtherCorner("rounded-app-tile"), false);
  assert.deepEqual(mapCorner("rounded-app-tile", { control: false, mark: false }), {
    action: "keep",
    rule: "kept",
  });
  // A side form is not the role: it is a hand-typed corner like any other.
  assert.equal(isOtherCorner("rounded-t-app-tile"), true);
  assert.equal(isOtherCorner("rounded-s-app-tile"), true);
  const { other } = countCorners(
    'export const A = () => <span className="rounded-app-tile rounded-e-app-tile" />;\n',
  );
  assert.equal(other, 1);
});
