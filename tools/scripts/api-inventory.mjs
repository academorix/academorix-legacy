#!/usr/bin/env node
// temporary shim (ACA-2841): remove after box cutover
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const target = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../packages/academorix/cli/src/scripts/api/api-inventory.script.mjs",
);
process.exit(
  spawnSync(process.execPath, [target, ...process.argv.slice(2)], { stdio: "inherit" }).status ?? 1,
);
