// Academorix file contract:
// Purpose: finds the repository root (the folder holding pnpm-workspace.yaml) from any working directory.
// Boundary: reads the file system only; never writes.
// Runtime: node
// Governing contract: packages/academorix/cli/AGENTS.md
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

/** @param {string} [from] */
export function findRepoRoot(from = process.cwd()) {
  let dir = resolve(from);
  for (;;) {
    if (existsSync(join(dir, "pnpm-workspace.yaml"))) return dir;
    const up = dirname(dir);
    if (up === dir) throw new Error(`not inside the academorix repository (from ${from})`);
    dir = up;
  }
}
