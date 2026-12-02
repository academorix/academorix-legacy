#!/usr/bin/env node
/*
 * `pnpm --filter @academorix/console test`: every `scripts/*.test.mjs` AND every `src/**\/*.test.ts(x)` under `node --test`,
 * with the repo's TypeScript resolver and `--experimental-transform-types` (some sources use TypeScript-only syntax, such as
 * parameter properties, which plain type stripping refuses). That flag exists on the repo's pinned Node (24, `mise.toml`); a
 * newer Node that dropped it (26) re-runs the tests on the pinned one through `mise exec`, and says so. Extra arguments replace
 * the file list.
 *
 * Until 18 Nov 2026 only `scripts/*.test.mjs` ran: the 29 `node:test` files under `src/` were never collected, so CI never ran
 * them (found by the lead's reviewers, F35). `register-vite-env.mjs` gives Vite-only `import.meta.env` a stand-in so source
 * modules that read it at load time can be tested.
 */
import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";

const flags = [
  "--experimental-transform-types",
  "--no-warnings",
  "--import",
  "../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs",
  "--import",
  "./scripts/register-vite-env.mjs",
];
const pinned = process.allowedNodeEnvironmentFlags.has("--experimental-transform-types");
const asked = process.argv.slice(2);
const scriptTests = readdirSync(new URL("./__tests__/", import.meta.url))
  .filter((f) => f.endsWith(".test.mjs"))
  .sort()
  .map((f) => `scripts/__tests__/${f}`);
const srcTests = readdirSync(new URL("../src/", import.meta.url), { recursive: true })
  .map(String)
  .filter((f) => /\.test\.tsx?$/.test(f) && !f.split(/[\\/]/).includes("node_modules"))
  .sort()
  .map((f) => `src/${f.replaceAll("\\", "/")}`);
const files = asked.length ? asked : [...scriptTests, ...srcTests];
const [cmd, args] = pinned
  ? [process.execPath, [...flags, "--test", ...files]]
  : ["mise", ["exec", "--", "node", ...flags, "--test", ...files]];
if (!pinned)
  console.warn(`Node ${process.version} has no type transform: running the tests on mise's Node.`);
const r = spawnSync(cmd, args, { stdio: "inherit" });
if (r.error) {
  console.error(`Run the console tests on Node 24 (mise.toml): ${r.error.message}`);
  process.exit(1);
}
process.exit(r.status ?? 1);
