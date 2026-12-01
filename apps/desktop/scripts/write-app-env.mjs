#!/usr/bin/env node
// Academorix file contract:
// Purpose: writes dist/app-env.json, the build facts the main process reads (env, API origin, picture hosts, version).
// Boundary: public values only, from the same variables the console build reads; never a secret. Refuses a production
//           build before the cutover (plan R5, ACA-761).
// Runtime: node (Node 24 runs the TypeScript import directly).
// Governing contract: apps/desktop/README.md ("Build facts").

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { appEnvFromProcess } from "../src/functions/app-env.function.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const consolePkg = JSON.parse(
  readFileSync(join(root, "../academorix/console/package.json"), "utf8"),
);
const facts = appEnvFromProcess(
  process.env,
  process.env.ACADEMORIX_DESKTOP_VERSION ?? consolePkg.version,
);
if (!facts.ok) {
  console.error(
    `write-app-env: ${facts.error} (set VITE_APP_ENV and VITE_API_URL as for the console build)`,
  );
  process.exit(1);
}
if (!facts.value.imgHosts.length)
  console.warn(
    "write-app-env: DESKTOP_IMG_HOSTS is not set, so img-src allows any https host (as the Tauri build).",
  );
mkdirSync(join(root, "dist"), { recursive: true });
writeFileSync(join(root, "dist/app-env.json"), `${JSON.stringify(facts.value, null, 2)}\n`);
