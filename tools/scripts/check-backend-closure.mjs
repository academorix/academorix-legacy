#!/usr/bin/env node
// Blocking guard: the backend's dependency closure holds no UI package (hotfix ACA-2850, 29 Nov 2026).
// The rule, what counts as a UI package and the closure are in lib/backend-closure.mjs.
//
//   node tools/scripts/check-backend-closure.mjs [--root <repo root>]
//
// Exit 1 with one line per offending edge or import; exit 0 and a one-line summary otherwise.
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { scanBackendClosure } from "./lib/backend-closure.mjs";

const argv = process.argv.slice(2);
const i = argv.indexOf("--root");
const root =
  i >= 0 ? resolve(argv[i + 1]) : resolve(dirname(fileURLToPath(import.meta.url)), "../..");

const { closure, findings } = scanBackendClosure(root);
if (findings.length) {
  for (const f of findings)
    console.error(`${f.path}${f.line ? `:${f.line}` : ""} [${f.rule}] ${f.message}`);
  console.error(`\n${findings[0].fix}`);
  process.exit(1);
}
console.log(
  `backend-closure: ${closure.length} packages in the backend closure, none reaches a UI package.`,
);
