// Numbers and tables over the product map (lib/product-map.mjs): the matrix of products, the
// crossings to resolve, the wider candidates with their crossings, and the size of each product.
// Pure functions over `buildMap()`'s result; nothing here reads the disk.

const sum = (rows, f) => rows.reduce((n, r) => n + f(r), 0);
const sites = (r) => r.lines.length;

/** Rows that count as a link between code: not a test, not inside one unit. */
export const isLink = (r) => !r.test && !r.intra;

/** products x products: links (one per file and target) and sites (one per line). */
export function matrix(edges) {
  const m = {};
  for (const r of edges.filter(isLink)) {
    const a = r.fromProduct ?? "unplaced";
    const b = r.toProduct ?? "unplaced";
    const cell = ((m[a] ??= {})[b] ??= { links: 0, sites: 0 });
    cell.links += 1;
    cell.sites += sites(r);
  }
  return m;
}

/** Product to product crossings and kernel-to-product reaches: what the check reports. */
export function crossings(edges) {
  return edges.filter((r) => isLink(r) && (r.kind === "crossing" || r.kind === "from-kernel"));
}

/** Rows inside one unit whose two files are in different products: the cost of splitting it. */
export function splitEdges(edges) {
  return edges.filter((r) => r.intra && !r.test && r.fromProduct !== r.toProduct);
}

/** Per product key or label: units, crossings in, crossings out and the three worst crossings (most lines). */
export function candidateTable(edges, units, placer, labels) {
  const out = [];
  for (const label of labels) {
    const unitIds = units
      .filter(
        (u) => placer.ofUnit(u.id).product === label || placer.ofUnit(u.id).labels.includes(label),
      )
      .map((u) => u.id);
    const from = (r) => r.fromProduct === label || r.fromLabels.includes(label);
    const to = (r) => r.toProduct === label || r.toLabels.includes(label);
    const links = edges.filter(isLink);
    const outRows = links.filter((r) => from(r) && !to(r) && r.toProduct !== "platform");
    const inRows = links.filter((r) => to(r) && !from(r) && r.kind !== "shell");
    const shellIn = links.filter((r) => to(r) && !from(r) && r.kind === "shell");
    const kernelOut = links.filter((r) => from(r) && !to(r) && r.toProduct === "platform");
    const worst = [...outRows, ...inRows]
      .sort((x, y) => sites(y) - sites(x) || (x.path < y.path ? -1 : 1))
      .slice(0, 3)
      .map((r) => ({
        from: `${r.path}:${r.line}`,
        to: r.to,
        sites: sites(r),
        names: r.names.slice(0, 4),
      }));
    out.push({
      label,
      units: unitIds,
      linksOut: outRows.length,
      sitesOut: sum(outRows, sites),
      linksIn: inRows.length,
      sitesIn: sum(inRows, sites),
      shellIn: shellIn.length,
      kernelOut: kernelOut.length,
      worst,
    });
  }
  return out;
}

/** Every processor call outside the seam (tests are listed apart). */
export function processorsOutsideSeam(processors) {
  return processors.filter((p) => !p.inSeam);
}
