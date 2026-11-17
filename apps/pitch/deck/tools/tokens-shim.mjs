// Academorix file contract:
// Purpose: Stand-in for @stackra/tokens (parseColor / toHex / contrastRatio), which the deck engine uses for contrast maths, built on the copy of culori already in this repo's node_modules.
// Boundary: what tokens-shim declares and nothing the rest of this unit owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md

// Stand-in for @stackra/tokens (parseColor / toHex / contrastRatio), which the deck engine uses
// for contrast maths, built on the copy of culori already in this repo's node_modules.
// Pass it to the engine as STACKRA_TOKENS_DIST when the real library is not built.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../..");
const store = path.join(repo, "node_modules/.pnpm");
const dir = fs.existsSync(store)
  ? fs.readdirSync(store).find((d) => d.startsWith("culori@"))
  : null;
if (!dir) throw new Error(`tokens-shim: culori not found under ${store}; run pnpm install`);
const { parse, converter, formatHex, wcagContrast } = await import(
  pathToFileURL(path.join(store, dir, "node_modules/culori/src/index.js")).href
);
const toRgb = converter("rgb");

export function parseColor(v) {
  const c = toRgb(parse(v));
  if (!c) throw new Error("bad colour " + v);
  return { r: c.r, g: c.g, b: c.b, a: c.alpha ?? 1, mode: "rgb" };
}
export function toHex(v) {
  const c = toRgb(parse(v));
  if (!c) throw new Error("bad colour " + v);
  return formatHex(c);
}
export function contrastRatio(a, b) {
  return wcagContrast({ mode: "rgb", ...a, alpha: a.a }, { mode: "rgb", ...b, alpha: b.a });
}
