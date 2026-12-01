#!/usr/bin/env node
// The product map (product boundaries, 17 Nov 2026): every unit placed in a product, every crossing
// between products with file and line, every processor call outside the payments seam.
//
//   node packages/academorix/cli/bin/academorix.mjs structure product-map              write .generated/product-map.json
//   node packages/academorix/cli/bin/academorix.mjs structure product-map --check      exit 1 when that file is stale (pnpm product:map:check, in
//                                                  packages/academorix/cli/src/core/scripts/ci/full-checks.sh's static checks)
//   node packages/academorix/cli/bin/academorix.mjs structure product-map --summary    print the tables, write nothing
//
// Read-only for the product tree; the one file it writes is the generated map next to the check.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  buildMap,
  productSizes,
  splitReport,
} from "../../structure/functions/product-map.function.mjs";
import {
  candidateTable,
  crossings,
  isLink,
  matrix,
  processorsOutsideSeam,
  splitEdges,
} from "../../structure/functions/product-map-summary.function.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../../../../../..");
export const MAP_PATH = ".generated/product-map.json";

/** The machine-readable map. Deterministic: no date, no duration, stable order. */
export function documentOf(map) {
  const { units, placer, sizes, edges, tables, processors, placement } = map;
  const links = edges.filter(isLink);
  const pick = (r) => ({
    path: r.path,
    line: r.line,
    lines: r.lines.slice(0, 12),
    from: r.from,
    to: r.to,
    via: r.via,
    fromProduct: r.fromProduct,
    toProduct: r.toProduct,
    fromLabels: r.fromLabels,
    toLabels: r.toLabels,
    names: r.names.slice(0, 8),
    toPaths: r.toPaths.slice(0, 4),
  });
  return {
    version: 1,
    status: placement.status ?? null,
    folders: placement.folders ?? {},
    products: placement.products,
    units: units.map((u) => {
      const p = placer.ofUnit(u.id);
      return {
        id: u.id,
        kind: u.kind,
        name: u.name,
        product: p.product,
        labels: p.labels,
        shell: p.shell,
        ...sizes[u.id],
        database: tables[u.id]?.database ?? null,
        tables: tables[u.id]?.tables ?? [],
      };
    }),
    sizes: productSizes(root, map.files, units, placer),
    matrix: matrix(edges),
    crossings: crossings(edges).map(pick),
    shellMounts: links.filter((r) => r.kind === "shell").length,
    unplaced: units.filter((u) => !placer.ofUnit(u.id).product).map((u) => u.id),
    splitEdges: splitEdges(edges).map(pick),
    candidates: candidateTable(edges, units, placer, [
      ...placement.products.filter((p) => p !== "platform"),
      ...(placement.labels ?? []),
    ]),
    processorsOutsideSeam: processorsOutsideSeam(processors),
    testRows: edges.filter(
      (r) => r.test && !r.intra && (r.kind === "crossing" || r.kind === "from-kernel"),
    ).length,
  };
}

export const render = (doc) => `${JSON.stringify(doc, null, 1)}\n`;

/** Whether the map at `target` is exactly what `doc` renders to (`--check`): a missing, stale or hand-edited map is not. */
export function mapIsCurrent(target, doc) {
  return existsSync(target) && readFileSync(target, "utf8") === render(doc);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2);
  const arg = (name) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : null);
  const known = new Set(["--placement", "--split", "--summary", "--check", "--root"]);
  const bad = argv.filter((a) => a.startsWith("-") && !known.has(a));
  if (bad.length) {
    console.error(`product-map: unknown option ${bad.join(" ")}; known: ${[...known].join(" ")}`);
    process.exit(2);
  }
  const base = arg("--root") ? resolve(arg("--root")) : root; // --root is for --split on another worktree (a lane's branch)
  const map = buildMap(base, {
    placementPath:
      arg("--placement") ??
      resolve(root, "packages/academorix/cli/src/config/structure/product-units.json"),
  });
  if (arg("--split")) {
    await new Promise((done) =>
      process.stdout.write(
        `${JSON.stringify(splitReport(base, map, arg("--split")), null, 1)}\n`,
        done,
      ),
    );
    process.exit(0);
  }
  const doc = documentOf(map);
  if (argv.includes("--summary")) {
    console.log(
      JSON.stringify({ matrix: doc.matrix, sizes: doc.sizes, unplaced: doc.unplaced }, null, 1),
    );
    console.log(
      "crossings",
      doc.crossings.length,
      "split edges",
      doc.splitEdges.length,
      "processors outside seam",
      doc.processorsOutsideSeam.length,
    );
    for (const c of doc.candidates)
      console.log(
        c.label.padEnd(13),
        `units ${c.units.length}`,
        `out ${c.linksOut}`,
        `in ${c.linksIn}`,
        `shellIn ${c.shellIn}`,
      );
  } else if (argv.includes("--check")) {
    const same = mapIsCurrent(resolve(root, MAP_PATH), doc);
    if (!same)
      console.error(
        `${MAP_PATH} is stale: run node packages/academorix/cli/bin/academorix.mjs structure product-map`,
      );
    process.exit(same ? 0 : 1);
  } else {
    writeFileSync(resolve(root, MAP_PATH), render(doc));
    console.log(`wrote ${MAP_PATH}`);
  }
}
