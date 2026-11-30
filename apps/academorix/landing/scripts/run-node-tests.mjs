#!/usr/bin/env node
/*
 * Runs the given `node --test` files with `--experimental-transform-types` (some sources use
 * TypeScript-only syntax that plain type stripping refuses). That flag exists on the repo's pinned
 * Node (24, `mise.toml`); a newer Node that dropped it (26) re-runs the files on the pinned one
 * through `mise exec`, and says so. Same rule as apps/academorix/console/scripts/run-node-tests.mjs.
 */
import { spawnSync } from "node:child_process";

const flags = ["--experimental-transform-types", "--no-warnings=ExperimentalWarning"];
const files = process.argv.slice(2);
if (files.length === 0) {
  console.error("usage: node scripts/run-node-tests.mjs <test files…>");
  process.exit(1);
}
const pinned = process.allowedNodeEnvironmentFlags.has("--experimental-transform-types");
const [cmd, args] = pinned
  ? [process.execPath, [...flags, "--test", ...files]]
  : ["mise", ["exec", "--", "node", ...flags, "--test", ...files]];
if (!pinned)
  console.warn(`Node ${process.version} has no type transform: running the tests on mise's Node.`);
const r = spawnSync(cmd, args, { stdio: "inherit" });
if (r.error) {
  console.error(`Run the landing tests on Node 24 (mise.toml): ${r.error.message}`);
  process.exit(1);
}
process.exit(r.status ?? 1);
