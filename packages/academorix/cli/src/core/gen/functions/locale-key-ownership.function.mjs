// Academorix file contract:
// Purpose: the read-only key-ownership map of ADR 0084 wave 0 (section 11, "Locale namespaces in the waves"): every key of the flat English catalogue, grouped by its first two segments, with the units and modules whose code names it, so each product wave can move a key to the module that reads it.
// Boundary: reads the flat English catalogue and every tracked source file as text; finds full key literals only (a key built at run time from parts is not seen, so a prefix with no reader is "unread here", never "unused"). Writes nothing itself.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/adr/0084-module-contribution-points.md (section 11)
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { flattenCatalogue, langFiles, moduleOf } from "./contributions.function.mjs";
import { listUnits, makeLocator } from "../../structure/functions/product-map.function.mjs";

const SOURCE = /\.(ts|tsx|mts|js|jsx|mjs)$/;
const TEST = /(\.|\/)(test|spec)\.[a-z]+$|(^|\/)__tests__\//;
const LITERAL = /["'`]([A-Za-z][\w-]*(?:\.[\w-]+)+)["'`]/g;
const byCodePoint = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/** The prefix a key is grouped by: its first two segments. */
export const prefixOf = (key) => key.split(".").slice(0, 2).join(".");

/**
 * { version, note, catalogue, prefixes: { "<a>.<b>": { keys, read, readers: { "<unit>#<module>": n } } } }
 * `read` counts the prefix's keys some file names; `readers` counts key reads per unit and module.
 */
export function keyOwnership(root, files) {
  const flat = langFiles(files).flat.find(
    (f) => f.locale === "en" && f.path.startsWith("packages/"),
  );
  if (!flat)
    return { version: 1, note: "no flat English catalogue", catalogue: null, prefixes: {} };
  const keys = new Set(
    Object.keys(flattenCatalogue(JSON.parse(readFileSync(join(root, flat.path), "utf8")))),
  );
  const locate = makeLocator(listUnits(root, files));
  const prefixes = {};
  const readKeys = new Map();
  for (const k of [...keys].sort(byCodePoint)) {
    const p = prefixOf(k);
    prefixes[p] ??= { keys: 0, read: 0, readers: {} };
    prefixes[p].keys += 1;
  }
  for (const f of files) {
    if (!SOURCE.test(f) || TEST.test(f) || f.includes("/assets/lang/")) continue;
    const text = readFileSync(join(root, f), "utf8");
    const reader = `${locate(f) ?? "(none)"}#${moduleOf(f) ?? "-"}`;
    for (const m of text.matchAll(LITERAL)) {
      if (!keys.has(m[1])) continue;
      const p = prefixOf(m[1]);
      prefixes[p].readers[reader] = (prefixes[p].readers[reader] ?? 0) + 1;
      if (!readKeys.has(m[1])) readKeys.set(m[1], true);
    }
  }
  for (const k of readKeys.keys()) prefixes[prefixOf(k)].read += 1;
  for (const p of Object.values(prefixes))
    p.readers = Object.fromEntries(
      Object.entries(p.readers).sort((a, b) => byCodePoint(a[0], b[0])),
    );
  return {
    version: 1,
    note: "Read-only (ADR 0084 wave 0): flat catalogue keys by their first two segments and the units#modules whose code names them. Written by `pnpm academorix gen contributions --key-ownership`; keys built at run time are not seen.",
    catalogue: flat.path,
    prefixes,
  };
}
