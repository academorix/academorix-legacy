#!/usr/bin/env node
/*
 * Console bundle diet, round 2: a web console bundle holds none of the desktop app's own code.
 * Chained onto `pnpm --filter @academorix/console build` after `vite build`: unless Tauri's CLI is
 * running the build (`TAURI_ENV_PLATFORM`, the desktop app's `beforeBuildCommand`), every text file
 * in `dist` is scanned for the desktop markers (`src/build/desktop.plugin.ts`: shell commands only desktop code
 * calls, the desktop sign-in's test id, the desktop strings' keys) and no source map may list a
 * desktop-only module. The desktop app's build carries that code on purpose and is not scanned.
 *
 *   node scripts/no-desktop-in-web.mjs [--dist <dir>] [--desktop]
 *
 * Exit 0 clean (or a desktop build), 1 on a marker, 2 when `dist` is missing.
 */
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { desktopBuild, desktopLeaks } from "../src/build/desktop.plugin.ts";
import { readDist } from "./no-dev-tools-in-prod.mjs";

/** 0 clean or a desktop build, 1 leaked, 2 missing `dist`; `log` receives the report lines. */
export function checkWebDist(dist, desktop, log = console.error) {
  if (desktop) return 0;
  if (!existsSync(dist)) {
    log(`no-desktop-in-web: ${dist} does not exist (run the build first).`);
    return 2;
  }
  const leaks = desktopLeaks(readDist(dist));
  for (const l of leaks) log(`  ✗ ${l.path}: "${l.marker}"`);
  if (leaks.length) {
    log("no-desktop-in-web: the web bundle holds desktop-only code (see above).");
    return 1;
  }
  return 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({
    options: { dist: { type: "string" }, desktop: { type: "boolean" } },
    strict: true,
  });
  const dist = values.dist ?? fileURLToPath(new URL("../dist", import.meta.url));
  process.exit(checkWebDist(dist, values.desktop ?? desktopBuild(process.env)));
}
