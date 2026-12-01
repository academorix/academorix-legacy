/*
 * Regenerates the machine-made parts of the Oversight API spec from the route table
 * (`src/core/http/routes.ts`) and the contract's TypeScript types:
 *
 *   apps/academorix/help/src/internal/specs/oversight-api.md              the route tables (between `gen:routes` markers) and the contents table
 *   apps/academorix/help/src/internal/specs/oversight-api.openapi.json    OpenAPI 3.1
 *   src/core/http/schemas.generated.json          JSON Schema of the input and output of every call
 *
 * Run: `pnpm --filter @academorix/oversight-api gen:spec` (`--check` writes nothing and exits 1 on drift).
 * The same functions run in `src/contracts/__tests__/contract.spec-drift.test.ts`.
 */
import { readFileSync, writeFileSync } from "node:fs";
import {
  OPENAPI_PATH,
  REGENERATE_HINT,
  SCHEMAS_PATH,
  SPEC_PATH,
  applyRegions,
  generateAll,
} from "./spec/generate.ts";

const check = process.argv.includes("--check");
const generated = generateAll();
const spec = applyRegions(readFileSync(SPEC_PATH, "utf8"), generated.regions);

const files: [string, string][] = [
  [SPEC_PATH, spec],
  [OPENAPI_PATH, generated.openApiJson],
  [SCHEMAS_PATH, generated.schemasJson],
];

let drift = false;
for (const [path, text] of files) {
  let current = "";
  try {
    current = readFileSync(path, "utf8");
  } catch {
    // a file that does not exist yet is drift
  }
  if (current === text) continue;
  drift = true;
  if (!check) writeFileSync(path, text);
  console.warn(`${check ? "out of date" : "wrote"}: ${path}`);
}

if (generated.schemas.notes.length) console.warn(`notes: ${generated.schemas.notes.join("; ")}`);
if (check && drift) {
  console.error(`The generated spec files are out of date: ${REGENERATE_HINT}.`);
  process.exit(1);
}
if (!drift) console.warn("The generated spec files are up to date.");
