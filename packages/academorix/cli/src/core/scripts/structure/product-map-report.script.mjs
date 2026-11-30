#!/usr/bin/env node
// Render tables of the product map (.generated/product-map.json) as Markdown, for the report.
//
//   node packages/academorix/cli/bin/academorix.mjs structure product-map-report units        every unit: product, labels, files, lines, tables
//   node packages/academorix/cli/bin/academorix.mjs structure product-map-report sizes        files and lines per product and per label
//   node packages/academorix/cli/bin/academorix.mjs structure product-map-report matrix       product to product links and sites
//   node packages/academorix/cli/bin/academorix.mjs structure product-map-report candidates   the closing table: candidate, units, in, out, three worst
//   node packages/academorix/cli/bin/academorix.mjs structure product-map-report crossings    every crossing of the accepted view with file and line
//   node packages/academorix/cli/bin/academorix.mjs structure product-map-report processors   every processor call outside the seam
//   node packages/academorix/cli/bin/academorix.mjs structure product-map-report leaks        product words inside platform units
//
// Reads the generated map only; writes to stdout.
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { MAP_PATH } from "./product-map.script.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../../../../../..");
const table = (head, rows) =>
  [
    `| ${head.join(" | ")} |`,
    `|${head.map(() => "---").join("|")}|`,
    ...rows.map((r) => `| ${r.join(" | ")} |`),
  ].join("\n");
const n = (x) => String(x ?? 0);

export const sections = {
  units: (d) =>
    table(
      ["Unit", "Kind", "Product", "Labels", "Files", "Source", "Lines", "Tables"],
      d.units.map((u) => [
        `\`${u.id}\``,
        u.kind,
        u.product ?? "unplaced",
        u.labels.join(", ") || "-",
        n(u.files),
        n(u.source),
        n(u.lines),
        u.tables.length ? n(u.tables.length) : "-",
      ]),
    ),
  sizes: (d) =>
    `${table(
      ["Product", "Files", "Source files", "Test files", "Lines"],
      Object.entries(d.sizes.products).map(([k, v]) => [
        k,
        n(v.files),
        n(v.source),
        n(v.tests),
        n(v.lines),
      ]),
    )}\n\n${table(
      ["Label", "Files", "Source files", "Test files", "Lines"],
      Object.entries(d.sizes.labels).map(([k, v]) => [
        k,
        n(v.files),
        n(v.source),
        n(v.tests),
        n(v.lines),
      ]),
    )}`,
  matrix: (d) => {
    const keys = [
      ...new Set(Object.entries(d.matrix).flatMap(([a, row]) => [a, ...Object.keys(row)])),
    ].sort();
    return table(
      ["from \\ to", ...keys],
      keys.map((a) => [
        a,
        ...keys.map((b) =>
          d.matrix[a]?.[b] ? `${d.matrix[a][b].links} / ${d.matrix[a][b].sites}` : ".",
        ),
      ]),
    );
  },
  candidates: (d) =>
    table(
      [
        "Candidate",
        "Units",
        "In",
        "Out",
        "Shell in",
        "Three worst crossings (file:line, target, lines)",
      ],
      d.candidates.map((c) => [
        c.label,
        n(c.units.length),
        n(c.linksIn),
        n(c.linksOut),
        n(c.shellIn),
        c.worst.map((w) => `\`${w.from}\` -> ${w.to} (${w.sites})`).join("<br>") || "-",
      ]),
    ),
  crossings: (d) =>
    table(
      ["From", "Line", "To unit", "From product", "To product", "Names"],
      d.crossings.map((c) => [
        `\`${c.path}\``,
        n(c.line),
        `\`${c.to}\``,
        c.fromProduct,
        c.toProduct,
        c.names.slice(0, 3).join(", ") || "-",
      ]),
    ),
  processors: (d) =>
    table(
      ["Processor", "File", "Line", "In a test", "Text"],
      d.processorsOutsideSeam.map((p) => [
        p.processor,
        `\`${p.path}\``,
        n(p.line),
        p.test ? "yes" : "no",
        `\`${p.text.replace(/\|/g, "\\|")}\``,
      ]),
    ),
  leaks: (d) =>
    table(
      ["Platform unit", "Product words (files)"],
      Object.entries(d.vocabulary ?? {}).map(([u, w]) => [
        `\`${u}\``,
        Object.entries(w)
          .map(([k, v]) => `${k} ${v.files}`)
          .join(", "),
      ]),
    ),
};

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const which = process.argv[2];
  if (!sections[which]) {
    console.error(`usage: product-map-report.mjs ${Object.keys(sections).join(" | ")}`);
    process.exit(2);
  }
  console.log(sections[which](JSON.parse(readFileSync(resolve(root, MAP_PATH), "utf8"))));
}
