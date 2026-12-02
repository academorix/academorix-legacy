// Academorix file contract:
// Purpose: `academorix check root-scripts`: fail when the root package.json holds a script that is not a standard entry point or a recorded gate alias (ACA-2999).
// Boundary: read-only; reads package.json and the gate files named in config/root-scripts.config.mjs.
// Runtime: node
// Governing contract: packages/academorix/cli/AGENTS.md
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { allowedRootScripts, pendingRootScripts } from "../../../config/root-scripts.config.mjs";
import { defineCommand } from "../../functions/define-command.function.mjs";
import { rootScriptFindings } from "../../functions/root-scripts.function.mjs";

export default defineCommand({
  group: "check",
  name: "root-scripts",
  summary:
    "fail on a root package.json script that is not a standard entry point (repo tasks are CLI commands)",
  run: ({ repoRoot, io }) => {
    const pkg = JSON.parse(readFileSync(join(repoRoot, "package.json"), "utf8"));
    const findings = rootScriptFindings({
      scripts: pkg.scripts ?? {},
      allowed: allowedRootScripts,
      pending: pendingRootScripts,
      read: (file) => {
        const path = join(repoRoot, file);
        return existsSync(path) ? readFileSync(path, "utf8") : null;
      },
    });
    if (findings.length === 0) {
      io.out(`root-scripts: ${Object.keys(pkg.scripts ?? {}).length} root script(s), all allowed`);
      return 0;
    }
    for (const line of findings) io.err(line);
    io.err(`root-scripts: ${findings.length} finding(s)`);
    return 1;
  },
});
