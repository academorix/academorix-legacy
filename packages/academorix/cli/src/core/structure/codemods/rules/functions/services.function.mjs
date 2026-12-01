// Academorix file contract:
// Purpose: the service-side rewrite rule of the shared move tool (codemods/move.mjs): the old path of a moved unit named
//   as a string (workflows, scripts, JSON, YAML, Python, .gitattributes), the named tsconfig paths of a package that left
//   its folder, the placement table's re-key, and the formatter on what was rewritten.
// Boundary: whole units only (a plan move whose from and to are folders of services/ or packages/); never edits docs/,
//   .claude/ or the lockfile (the plan runner regenerates that); dry run reports and writes nothing.
// Runtime: node
// Governing contract: the reorganising plan (handover/REORGANISING-PLAN.md) and the agreement of product-boundaries and
//   platform-foundations on handover/state-2026-11-18/product-boundaries.md
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  addPathEntries,
  escapeRe,
  filesNaming,
  packagePathEntries,
  rekeyPlacement,
} from "../../../../scripts/structure/product-move.script.mjs";

const isUnit = (m) => /^(services|packages)\//.test(m.from) && /^(services|packages)\//.test(m.to);

export async function after({ root, dry, moves, changed = [] }) {
  const units = moves.filter(isUnit);
  if (!units.length) return;
  const files = execFileSync("git", ["ls-files"], {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 1 << 28,
  })
    .split("\n")
    .filter(Boolean);
  // 1. strings that name an old unit path
  const moving = new Set(files.filter((f) => units.some((u) => f.startsWith(`${u.from}/`))));
  const touched = new Set(changed); // the files the core pass rewrote are formatted too
  for (const { from, to } of units) {
    const re = new RegExp(`${escapeRe(from)}(?![\\w-])`, "g");
    for (const f of filesNaming(root, from, moving)) {
      if (f.startsWith("tools/scripts/codemods/move-plans/")) continue; // a plan names the old paths on purpose
      const path = resolve(root, f);
      const text = readFileSync(path, "utf8");
      const next = text.replace(re, to);
      if (next === text) continue;
      touched.add(f);
      if (dry) console.log(`  string path: ${f}  (${from} -> ${to})`);
      else writeFileSync(path, next);
    }
  }
  // 2. a package that left packages/academorix is named one by one in services/tsconfig.json (Encore reads the
  //    `@academorix/*` wildcard before node_modules)
  const tsconfig = resolve(root, "services/tsconfig.json");
  for (const { from, to } of units.filter((u) => u.to.startsWith("packages/"))) {
    const pj = resolve(root, dry ? from : to, "package.json");
    if (!existsSync(pj) || !existsSync(tsconfig)) continue;
    const before = readFileSync(tsconfig, "utf8");
    const next = addPathEntries(
      before,
      packagePathEntries(JSON.parse(readFileSync(pj, "utf8")), to),
    );
    if (next === before) continue;
    touched.add("services/tsconfig.json");
    if (dry) console.log(`  tsconfig paths: services/tsconfig.json names ${to}`);
    else writeFileSync(tsconfig, next);
  }
  // 3. the placement table follows the units
  const table = resolve(root, "packages/academorix/cli/src/config/structure/product-units.json");
  if (existsSync(table)) {
    const json = JSON.parse(readFileSync(table, "utf8"));
    const next = JSON.stringify(rekeyPlacement(json, units), null, 2) + "\n";
    if (dry) console.log(`  placement table: ${units.length} unit(s) re-keyed`);
    else {
      writeFileSync(table, next);
      touched.add("packages/academorix/cli/src/config/structure/product-units.json");
    }
  }
  // 4. the repository's formatter on what was rewritten
  const formatter = resolve(root, "node_modules/.bin/oxfmt");
  const list = [...touched].filter((f) => /\.(ts|tsx|mjs|js|json)$/.test(f));
  if (!dry && existsSync(formatter))
    for (let i = 0; i < list.length; i += 100)
      try {
        execFileSync(formatter, ["-c", ".oxfmtrc.jsonc", ...list.slice(i, i + 100)], {
          cwd: root,
          stdio: "ignore",
        });
      } catch {
        console.log("  formatter reported files it could not format: run oxfmt before committing");
      }
}
