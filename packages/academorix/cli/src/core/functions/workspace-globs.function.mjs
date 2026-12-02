// Academorix file contract:
// Purpose: expands one `packages:` glob of pnpm-workspace.yaml to the workspace package folders it names (any depth of `*`).
// Boundary: reads the file system only; never writes.
// Runtime: node
// Governing contract: packages/academorix/cli/AGENTS.md
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";

/**
 * The folders one workspace glob names, relative to `root`, each holding a package.json: `dir`, `dir/*`, and a `*` at any
 * segment (`apps/*\/*`, the product folders of ACA-2841); a trailing `/**` reads as `/*`. A `!` exclusion, or a folder that
 * is not there, names none.
 * @param {string} root the repository root
 * @param {string} glob one entry of the `packages:` list
 * @returns {string[]} the package folders, sorted
 */
export function expandWorkspaceGlob(root, glob) {
  if (glob.startsWith("!")) return [];
  const segments = glob
    .replace(/\/\*\*$/, "/*")
    .split("/")
    .filter(Boolean);
  let dirs = [""];
  for (const segment of segments) {
    const next = [];
    for (const dir of dirs) {
      if (segment !== "*") {
        next.push(dir ? `${dir}/${segment}` : segment);
        continue;
      }
      let entries = [];
      try {
        entries = readdirSync(join(root, dir), { withFileTypes: true });
      } catch {
        continue;
      }
      for (const e of entries)
        if (e.isDirectory() && e.name !== "node_modules")
          next.push(dir ? `${dir}/${e.name}` : e.name);
    }
    dirs = next;
  }
  return dirs.filter((d) => existsSync(join(root, d, "package.json"))).sort();
}
