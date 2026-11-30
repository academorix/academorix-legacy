// Settings Codegen (spec 049, Requirement 7): compile the Registry into
// packages/academorix/api/src/core/generated/settings.ts.
//
//   pnpm --filter @academorix/backend settings:gen          write it
//   pnpm --filter @academorix/backend settings:gen:check    fail if it is stale (CI)
//
// Build time only: the Settings Service sends values, never UI (rule R7). Run by Node's own
// TypeScript support (see settings-gen.mjs); needs no Encore CLI and no secret.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { buildRegistry } from "@academorix/settings";
import { emitSettingsModule, i18nKeysOf } from "@academorix/settings/codegen";

import { DEFINITION_FILES } from "../platform/settings/src/modules/settings/functions/definitions.function";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../..");
const target = resolve(root, "packages/academorix/api/src/core/generated/settings.ts");
const check = process.argv.includes("--check");

const registry = buildRegistry(DEFINITION_FILES);
const generated = emitSettingsModule(registry);

// Every label / description / option key must exist in the EN and AR catalogs (Req 8.7).
const missing: string[] = [];
for (const lang of ["en", "ar"]) {
  const catalog = JSON.parse(
    readFileSync(resolve(root, `packages/figentra/i18n/assets/lang/${lang}.json`), "utf8"),
  ) as Record<string, string>;
  for (const k of i18nKeysOf(registry)) if (!(k in catalog)) missing.push(`${lang}: ${k}`);
}
if (missing.length) {
  console.error(`settings: message keys missing from the catalogs:\n  ${missing.join("\n  ")}`);
  process.exit(1);
}

const rel = relative(process.cwd(), target);
if (check) {
  let current = "";
  try {
    current = readFileSync(target, "utf8");
  } catch {
    /* missing = stale */
  }
  if (current !== generated) {
    console.error(`${rel} is stale — run \`pnpm --filter @academorix/backend settings:gen\`.`);
    process.exit(1);
  }
  process.stdout.write(`${rel} is current (${Object.keys(registry).length} keys).\n`);
} else {
  writeFileSync(target, generated);
  process.stdout.write(`wrote ${rel} (${Object.keys(registry).length} keys)\n`);
}
