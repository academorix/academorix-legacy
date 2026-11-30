#!/usr/bin/env node
// Blocking guard: the backend's dependency closure holds no UI package (hotfix ACA-2850, 29 Nov 2026).
// The rule, what counts as a UI package and the closure are in lib/backend-closure.mjs.
//
//   node packages/academorix/cli/src/core/scripts/deploy/check-backend-closure.mjs [--root <repo root>]
//
//   node packages/academorix/cli/src/core/scripts/deploy/check-backend-closure.mjs --bundle services/.encore/build/combined/combined/main.mjs
//   node packages/academorix/cli/src/core/scripts/deploy/check-backend-closure.mjs --externals <file of package names>
//
// `--bundle` and `--externals` (each may repeat) also read the build's real output: the bundle must not
// import a @academorix/* or @figentra/* package at runtime, and neither may the build's externals list.
// Exit 1 with one line per offending edge or import; exit 0 and a one-line summary otherwise.
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  bundleSpecifiers,
  externalsFrom,
  scanBackendClosure,
  scanWorkspaceRuntimeImports,
} from "../../structure/functions/backend-closure.function.mjs";

const argv = process.argv.slice(2);
const i = argv.indexOf("--root");
const root =
  i >= 0
    ? resolve(argv[i + 1])
    : resolve(dirname(fileURLToPath(import.meta.url)), "../../../../../../..");
const valuesOf = (flag) => argv.flatMap((a, n) => (a === flag && argv[n + 1] ? [argv[n + 1]] : []));

const { closure, findings } = scanBackendClosure(root);
for (const file of valuesOf("--bundle"))
  findings.push(
    ...scanWorkspaceRuntimeImports(root, bundleSpecifiers(readFileSync(file, "utf8")), file),
  );
for (const file of valuesOf("--externals"))
  findings.push(
    ...scanWorkspaceRuntimeImports(
      root,
      externalsFrom(readFileSync(file, "utf8")).map((specifier) => ({ specifier })),
      file,
    ),
  );
if (findings.length) {
  for (const f of findings)
    console.error(`${f.path}${f.line ? `:${f.line}` : ""} [${f.rule}] ${f.message}`);
  console.error(`\n${findings[0].fix}`);
  process.exit(1);
}
console.log(
  `backend-closure: ${closure.length} packages in the backend closure, none reaches a UI package; every workspace import is mapped to source.`,
);
