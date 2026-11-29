#!/usr/bin/env node
// Academorix file contract:
// Purpose: `pnpm --filter @academorix/desktop test`: every src/**/__tests__/*.test.ts and scripts/__tests__/*.test.mjs under node --test.
// Boundary: Electron is never loaded: the tests reach main-process logic through functions and ports (the box installs
//           with --ignore-scripts, so there is no Electron binary there; packaging and e2e run in CI).
// Runtime: node (Node 24, mise.toml), with type stripping.
// Governing contract: apps/desktop/README.md ("Tests").

import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";

const root = new URL("..", import.meta.url);
const found = (dir, pattern) =>
  readdirSync(new URL(dir, root), { recursive: true })
    .map(String)
    .filter((f) => pattern.test(f) && f.split(/[\\/]/).includes("__tests__"))
    .sort()
    .map((f) => `${dir}${f.replaceAll("\\", "/")}`);
const asked = process.argv.slice(2);
const files = asked.length
  ? asked
  : [...found("src/", /\.test\.ts$/), ...found("scripts/", /\.test\.mjs$/)];
const r = spawnSync(process.execPath, ["--no-warnings", "--test", ...files], {
  stdio: "inherit",
  cwd: new URL(".", root),
});
process.exit(r.status ?? 1);
