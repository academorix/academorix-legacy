// Academorix file contract:
// Purpose: runs an existing repo script (node file or shell file) as a command, passing arguments through and returning its exit code.
// Boundary: spawns one child with inherited stdio; never uses a shell string, so arguments are not re-interpreted.
// Runtime: node
// Governing contract: packages/academorix/cli/AGENTS.md
import { spawnSync } from "node:child_process";
import { extname, resolve } from "node:path";

/**
 * @param {string} repoRoot
 * @param {string} script path of the script relative to the repo root
 * @param {string[]} [args]
 * @returns {number} the script's exit code
 */
export function runScript(repoRoot, script, args = []) {
  const file = resolve(repoRoot, script);
  const [cmd, ...pre] = extname(file) === ".sh" ? ["bash", file] : [process.execPath, file];
  const result = spawnSync(cmd, [...pre, ...args], { cwd: repoRoot, stdio: "inherit" });
  return result.status ?? 1;
}
