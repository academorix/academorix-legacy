#!/usr/bin/env node
// Academorix file contract:
// Purpose: leaves dist/desktop-shell.json ({ "shell": "electron" }) after `pnpm build:desktop:electron`, so the desktop app's
//          `assemble` never packs a web (or Tauri) dist by mistake.
// Boundary: writes that one file; refuses a dist without index.html.
// Runtime: node.
// Governing contract: apps/desktop/README.md ("Building"); build/desktop.ts.

import { existsSync, writeFileSync } from "node:fs";

const shell = process.argv[2];
if (shell !== "electron") {
  console.error("desktop-shell-marker: usage: desktop-shell-marker.mjs electron");
  process.exit(1);
}
const dist = new URL("../dist/", import.meta.url);
if (!existsSync(new URL("index.html", dist))) {
  console.error("desktop-shell-marker: no dist/index.html; build the console first");
  process.exit(1);
}
writeFileSync(new URL("desktop-shell.json", dist), `${JSON.stringify({ shell })}\n`);
