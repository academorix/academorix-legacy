#!/usr/bin/env node
// The money catch-all's baseline, generated ONCE from the code (ACA-2583, CTO ruling 6, 28 Nov 2026).
//
//   node packages/academorix/cli/bin/academorix.mjs check module-gates-baseline           print the list it would write
//   node packages/academorix/cli/bin/academorix.mjs check module-gates-baseline --write   write it, only while no baseline exists
//
// Every exposed endpoint under money/commerce and money/finance must sit in a gated module row
// (packages/academorix/api/src/core/flags.gates.ts: a `server` or `own` row's paths or openPaths) or be
// one of the endpoints that already existed outside every row when the rule came in: this list.
// packages/academorix/cli/src/core/scripts/check/module-gates.script.mjs fails a money endpoint on neither (a new endpoint, or one in a new
// file) and a baseline entry that no longer names such an endpoint, so the list only shrinks. It is
// never regenerated: `--write` refuses while the file exists, so the baseline can't be used to wave a
// new endpoint through. An endpoint leaves the list by being gated (or named open in a row), moved
// or removed; its entry is then deleted by hand.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import {
  BASELINE_PATH,
  GATES_PATH,
  moneyEndpointsOutsideRows,
  readServiceFiles,
} from "./module-gates.script.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../../../../../..");

/** The baseline document for the tree at `repoRoot`. */
export async function baselineDocument(repoRoot = root) {
  const { MODULE_SERVER_GATES: gates } = await import(
    pathToFileURL(join(repoRoot, GATES_PATH)).href
  );
  return {
    rule: "ACA-2583, CTO ruling 6 (28 Nov 2026): money endpoints outside every module row on the day the rule came in. Generated once by packages/academorix/cli/src/core/scripts/check/module-gates-baseline.script.mjs; never regenerated, only shrinks.",
    endpoints: moneyEndpointsOutsideRows({ gates, files: readServiceFiles(repoRoot) }),
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const file = join(root, BASELINE_PATH);
  const doc = await baselineDocument();
  const text = `${JSON.stringify(doc, null, 2)}\n`;
  if (!process.argv.includes("--write")) {
    process.stdout.write(text);
    process.exit(0);
  }
  if (existsSync(file)) {
    const n = JSON.parse(readFileSync(file, "utf8")).endpoints?.length ?? 0;
    console.error(
      `${BASELINE_PATH} exists (${n} endpoints): the baseline is generated once and only shrinks. Gate a new money endpoint, or name it open in its module's row.`,
    );
    process.exit(1);
  }
  writeFileSync(file, text);
  console.log(`${BASELINE_PATH}: ${doc.endpoints.length} endpoints`);
}
