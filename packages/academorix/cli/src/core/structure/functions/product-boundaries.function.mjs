// Academorix file contract:
// Purpose: the product-boundaries gate: reads the crossings of the product map (a file of one product that imports a unit of another product, or reaches from the platform kernel into a product), names each by units and file, and compares them with the committed baseline.
// Boundary: pure functions over the map's edge rows; the command reads the tree and the baseline file; a crossing in the baseline is allowed, one that is not in it fails, and the baseline only shrinks unless a person runs --write.
// Runtime: node
// Governing contract: .generated/product-boundaries-baseline.json, apps/academorix/help/src/internal/standards/repo-layout.md (section 11)
import { crossings } from "./product-map-summary.function.mjs";

/** The committed record of the crossings that exist today (the existing ones the gate allows). */
export const BASELINE_PATH = ".generated/product-boundaries-baseline.json";

/** `services/academorix/money/commerce` becomes `services:commerce`: the layer and the unit name, so moving a unit between product folders changes no key. */
export function unitLabel(unit) {
  const parts = String(unit).split("/");
  return `${parts[0]}:${parts.at(-1)}`;
}

/** The key of one crossing: from unit, to unit, how it reaches (`via`), and the file relative to the unit that holds it. */
export function boundaryKey(row) {
  const rel = row.path.startsWith(`${row.from}/`) ? row.path.slice(row.from.length + 1) : row.path;
  return `${unitLabel(row.from)} > ${unitLabel(row.to)} | ${row.via} | ${rel}`;
}

/**
 * Every crossing of the product map as `{ key, path, line, fromProduct, toProduct }`, sorted by key (one row per key: the first line wins).
 * @param edges - the classified edge rows of `buildMap`.
 */
export function boundaryRows(edges) {
  const byKey = new Map();
  for (const r of crossings(edges)) {
    const key = boundaryKey(r);
    if (!byKey.has(key))
      byKey.set(key, {
        key,
        path: r.path,
        line: r.line,
        fromProduct: r.fromProduct,
        toProduct: r.toProduct,
      });
  }
  return [...byKey.values()].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}

/**
 * Compares today's crossings with the baseline.
 * @param rows - `boundaryRows(...)` of the tree.
 * @param baseline - the parsed baseline document, or null when there is none.
 * @returns `{ added, removed }`: `added` are crossings the baseline does not hold (they fail the gate), `removed` are baseline keys that no longer exist (the baseline can shrink).
 */
export function compareBoundaries(rows, baseline) {
  const known = new Set(baseline?.crossings ?? []);
  const now = new Set(rows.map((r) => r.key));
  return {
    added: rows.filter((r) => !known.has(r.key)),
    removed: [...known].filter((k) => !now.has(k)).sort(),
  };
}

/** The baseline document for a set of rows: stable order, no date. */
export function renderBaseline(rows) {
  return `${JSON.stringify(
    {
      version: 1,
      note: "Existing cross-product imports (from unit > to unit | how | file inside the from unit). `pnpm academorix check product-boundaries` fails on a crossing that is not listed; --write rewrites this file.",
      count: rows.length,
      crossings: rows.map((r) => r.key),
    },
    null,
    1,
  )}\n`;
}
