#!/usr/bin/env node
// Academorix file contract:
// Purpose: copies the console's Electron build (apps/academorix/console/dist, from `pnpm --filter @academorix/console build:desktop:electron`)
//          into renderer/, the folder the app:// protocol serves inside the asar.
// Boundary: copies only; refuses a console dist that is not the Electron build (its index.html must exist and the web
//           gate must not have run on it: the build leaves `desktop-shell.json` behind).
// Runtime: node.
// Governing contract: apps/desktop/README.md ("Building"); plan C5.

import { cpSync, existsSync, readFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dist = join(root, "../console/dist");
const marker = join(dist, "desktop-shell.json");
if (!existsSync(join(dist, "index.html")) || !existsSync(marker)) {
  console.error(
    "assemble: build the console first: pnpm --filter @academorix/console build:desktop:electron",
  );
  process.exit(1);
}
const shell = JSON.parse(readFileSync(marker, "utf8")).shell;
if (shell !== "electron") {
  console.error(
    `assemble: apps/academorix/console/dist is the ${shell} build, not the Electron one`,
  );
  process.exit(1);
}
rmSync(join(root, "renderer"), { recursive: true, force: true });
cpSync(dist, join(root, "renderer"), { recursive: true });
