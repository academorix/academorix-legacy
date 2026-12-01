// How big is each product's isolation: files, the import statements a move rewrites, the crossings to resolve
// and an estimate in days. The estimate is the lane's own, from the coefficients below; the counts are measured.
import { isLink } from "./product-map-summary.function.mjs";
import { targetOf } from "#core/scripts/structure/product-move.script.mjs";

/** Days with the lanes frozen. Counts are measured; these coefficients are the lane's judgement (stated in the report). */
export const COEFFICIENTS = {
  wholeUnitMove: 0.25, // the move script, the proof of no wire change, the lane check
  serviceCarve: 2, // a new service out of a mixed one: files, topic and cron ownership, migrations, erasure registration
  tableMove: 0.25, // per table that changes database (cost today: migrations only)
  packageSlice: 1.5, // a slice of api / domain into its own package, with the umbrella barrel kept
  perCrossings: 25, // crossings one person resolves in a day (an event, a contract call, a moved helper)
  generatorSplit: 2, // per generated file written for all products that the generator must split (api client, query keys, ids)
};

/** Per product (except academorix and platform): measured size and the estimate. */
export function sizeTable(map, doc, { layout = "core" } = {}) {
  const { placer, edges, units, placement } = map;
  const rows = [];
  const products = placement.products.filter((p) => p !== "platform");
  for (const P of products) {
    const wholeUnits = units.filter(
      (u) =>
        placer.ofUnit(u.id).product === P &&
        targetOf(u, P, layout, placement.units?.[u.id]?.moveTo ?? null),
    );
    const carved = new Map(); // unit -> side files
    for (const r of placement.fileRules ?? []) {
      const base = placer.ofUnit(r.unit).product;
      if (r.product === P && base !== P && !placement.units?.[r.unit]?.carve?.[P]?.stay)
        carved.set(r.unit, true);
    }
    let imports = 0;
    let clientCalls = 0;
    const importers = new Set();
    for (const r of edges) {
      if (r.toProduct !== P) continue;
      const toBase = placer.ofUnit(r.to).product;
      const moves =
        (toBase === P && wholeUnits.some((u) => u.id === r.to)) ||
        (toBase !== P && carved.has(r.to));
      if (!moves) continue;
      if (r.via === "client") clientCalls += r.lines.length;
      else if (r.via === "relative" || r.via === "package") {
        if (r.via === "package" && toBase === P && !carved.has(r.to)) continue; // same package name, nothing to rewrite
        imports += r.lines.length;
        importers.add(r.path);
      }
    }
    const crossingRows = edges.filter(
      (r) =>
        isLink(r) &&
        (r.kind === "crossing" || r.kind === "from-kernel") &&
        (r.fromProduct === P || r.toProduct === P),
    );
    const tables = [...carved.keys()].reduce((n, u) => {
      const tr = (placement.tableRules ?? [])
        .filter((t) => t.unit === u && t.product === P)
        .map((t) => new RegExp(t.match));
      return n + (map.tables[u]?.tables ?? []).filter((t) => tr.some((re) => re.test(t))).length;
    }, 0);
    const serviceCarves = [...carved.keys()].filter((u) => u.startsWith("services/")).length;
    const packageSlices = [...carved.keys()].filter((u) => u.startsWith("packages/")).length;
    const c = COEFFICIENTS;
    const days =
      wholeUnits.length * c.wholeUnitMove +
      serviceCarves * c.serviceCarve +
      tables * c.tableMove +
      packageSlices * c.packageSlice +
      crossingRows.length / c.perCrossings;
    rows.push({
      product: P,
      files: doc.sizes.products[P]?.files ?? 0,
      sourceLines: doc.sizes.products[P]?.lines ?? 0,
      wholeUnitMoves: wholeUnits.length,
      carves: serviceCarves + packageSlices,
      tablesMoved: tables,
      importStatements: imports,
      importFiles: importers.size,
      clientCallsToRename: clientCalls,
      crossings: crossingRows.length,
      days: Math.round(days * 10) / 10,
    });
  }
  return rows;
}
