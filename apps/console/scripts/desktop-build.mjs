#!/usr/bin/env node
/*
 * `pnpm tauri:build` / `tauri:build:staging` (backlog 3D.5): builds the desktop installers for one
 * channel. The channel decides the whole build — it sets VITE_APP_ENV (so tauri's
 * `beforeBuildCommand: pnpm build` makes the right console bundle with the right API origin and
 * workspace apex, instead of a default development bundle) and the generated Tauri config
 * (CSP, identifier, updater) from the same env. Refuses to start without VITE_API_URL.
 *
 *   node scripts/desktop-build.mjs <staging|production> [extra tauri build args…]
 */
import { spawnSync } from "node:child_process";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

import { writeDesktopConfig } from "./desktop-config.mjs";

const [channelArg, ...rest] = process.argv.slice(2);
let built;
try {
  built = writeDesktopConfig(channelArg);
} catch (e) {
  console.error(`desktop-build: ${e instanceof Error ? e.message : String(e)}`);
  process.exit(1);
}

const env = { ...process.env, VITE_APP_ENV: built.channel, VITE_CONSOLE_APEX: built.apex };
const cwd = `${dirname(fileURLToPath(import.meta.url))}/..`;
const r = spawnSync("pnpm", ["exec", "tauri", "build", "--config", built.path, ...rest], {
  cwd,
  env,
  stdio: "inherit",
  shell: process.platform === "win32",
});
process.exit(r.status ?? 1);
