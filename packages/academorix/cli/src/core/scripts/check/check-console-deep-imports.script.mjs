#!/usr/bin/env node
// Report-only check (ACA-168, ADR 0010 amendment 2026-11-26): console code outside a UI primitive
// folder (`apps/academorix/console/src/components/dashboard/{crud,drawer,bulk,pickers,refine}`) imports the
// folder through its `index.ts`, never a file inside it. Files inside a folder import each other
// directly, and tests import the file they test.
//
// It never fails: it lists the deep imports left, so they move to the folder import when their file
// is next touched. Some stay on purpose and are listed with the reason:
//   - a file a primitive folder itself imports (through any chain): importing the folder's index
//     from it would close an import cycle;
//   - a value import in a `.ts` module that node tests load: the index re-exports `.tsx`, which
//     `node --test` cannot load.
//
//   node packages/academorix/cli/bin/academorix.mjs check console-deep-imports [--root <repo root>] [--json]
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const FOLDERS = ["crud", "drawer", "bulk", "pickers", "refine"];
const DASH = "components/dashboard";
const isTest = (f) => /\.(test|spec)\.tsx?$/.test(f);

/** Module specifiers of every `import … from "x"`, `export … from "x"` and `import("x")` in `source`, with their line. */
export function importSpecifiers(source) {
  const out = [];
  const re = /(?:\b(?:import|export)\b[^"'`;]*?\bfrom\s*|\bimport\s*\(\s*)["']([^"']+)["']/g;
  let m;
  while ((m = re.exec(source))) {
    out.push({ spec: m[1], line: source.slice(0, m.index).split("\n").length });
  }
  return out;
}

/**
 * The primitive folder a specifier imported from `fromRel` (a path under `src/`) reaches deep, or
 * null when it is the folder's index, another module, or an import inside the same folder.
 */
export function deepTarget(fromRel, spec) {
  let target;
  if (spec.startsWith("@/")) target = spec.slice(2);
  else if (spec.startsWith(".")) target = path.posix.join(path.posix.dirname(fromRel), spec);
  else return null;
  target = target.replace(/\.(tsx?|js)$/, "");
  for (const f of FOLDERS) {
    const dir = `${DASH}/${f}`;
    if (!target.startsWith(`${dir}/`)) continue;
    if (target === `${dir}/index`) return null;
    if (fromRel.startsWith(`${dir}/`)) return null;
    return f;
  }
  return null;
}

function* walk(dir, base = dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === "node_modules") continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) yield* walk(p, base);
    else if (/\.tsx?$/.test(e.name) && !isTest(e.name) && !e.name.endsWith(".d.ts"))
      yield path.relative(base, p).split(path.sep).join("/");
  }
}

/** Every deep import in the console's `src/`: [{ file, line, spec, folder }]. */
export function scan(root) {
  const src = path.join(root, "apps/academorix/console/src");
  const out = [];
  for (const rel of walk(src))
    for (const { spec, line } of importSpecifiers(fs.readFileSync(path.join(src, rel), "utf8"))) {
      const folder = deepTarget(rel, spec);
      if (folder) out.push({ file: `apps/academorix/console/src/${rel}`, line, spec, folder });
    }
  return out;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const i = process.argv.indexOf("--root");
  const root =
    i >= 0
      ? path.resolve(process.argv[i + 1])
      : path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../../../../..");
  const found = scan(root);
  if (process.argv.includes("--json")) {
    console.log(JSON.stringify(found, null, 2));
  } else if (found.length === 0) {
    console.log(
      "check-console-deep-imports: every console import of a UI primitive folder uses its index",
    );
  } else {
    const by = Object.groupBy(found, (d) => d.folder);
    console.log(
      `check-console-deep-imports (report only): ${found.length} deep import(s) of a UI primitive folder — use the folder's index when the file is next touched (ADR 0010)`,
    );
    for (const [folder, list] of Object.entries(by)) {
      console.log(`  ${folder}/ (${list.length})`);
      for (const d of list) console.log(`    ${d.file}:${d.line} "${d.spec}"`);
    }
  }
}
