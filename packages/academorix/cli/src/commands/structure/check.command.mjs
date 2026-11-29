// Academorix file contract:
// Purpose: `academorix structure check`: the layout report (banned folders, wrong kind folder, missing unit files, tests outside __tests__).
// Boundary: passes through to packages/academorix/cli/src/scripts/structure/repo-layout-check.script.mjs until the tools move into this CLI (ACA-2841 step 5).
// Runtime: node
// Governing contract: docs/standards/repo-layout.md section 9
import { execFileSync } from "node:child_process";
import { defineCommand } from "../../core/define-command.function.mjs";
import { runScript } from "../../core/run-script.function.mjs";

/** Tracked files that carry the shim mark. */
export function listShims(repoRoot) {
  try {
    return execFileSync(
      "git",
      [
        "grep",
        "-l",
        "-F",
        "temporary shim (ACA-2841)",
        "--",
        ".",
        ":(exclude)packages/academorix/cli",
      ],
      { cwd: repoRoot, encoding: "utf8" },
    )
      .split("\n")
      .filter(Boolean)
      .sort();
  } catch {
    return [];
  }
}

export default defineCommand({
  group: "structure",
  name: "check",
  summary: "report where tracked files drift from docs/standards/repo-layout.md",
  options: {
    json: { type: "boolean", summary: "print every finding as JSON" },
    strict: { type: "boolean", summary: "exit 1 on any finding" },
    unit: { type: "string", summary: "only findings under this path" },
  },
  run: ({ repoRoot, options, io }) => {
    const args = [];
    if (options.json) args.push("--json");
    if (options.strict) args.push("--strict");
    if (options.unit) args.push("--unit", String(options.unit));
    const code = runScript(
      repoRoot,
      "packages/academorix/cli/src/scripts/structure/repo-layout-check.script.mjs",
      args,
    );
    // shims left at old paths for callers outside the repo (ACA-2841); the list ends when the box has cut over
    if (!options.json) {
      const shims = listShims(repoRoot);
      io.out(
        shims.length
          ? `Temporary shims (remove after the box cutover, ACA-2841): ${shims.length}\n${shims.map((s) => `  ${s}`).join("\n")}`
          : "Temporary shims: none",
      );
    }
    return code;
  },
});
