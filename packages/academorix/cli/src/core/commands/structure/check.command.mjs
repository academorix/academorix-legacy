// Academorix file contract:
// Purpose: `academorix structure check`: the layout report (banned folders, wrong kind folder, missing unit files, tests outside __tests__).
// Boundary: passes through to packages/academorix/cli/src/core/scripts/structure/repo-layout-check.script.mjs until the tools move into this CLI (ACA-2841 step 5).
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/standards/repo-layout.md section 9
import { defineCommand } from "../../functions/define-command.function.mjs";
import { runScript } from "../../functions/run-script.function.mjs";

export default defineCommand({
  group: "structure",
  name: "check",
  summary:
    "report where tracked files drift from apps/academorix/docs/src/internal/standards/repo-layout.md",
  options: {
    json: { type: "boolean", summary: "print every finding as JSON" },
    strict: { type: "boolean", summary: "exit 1 on any finding" },
    unit: { type: "string", summary: "only findings under this path" },
  },
  run: ({ repoRoot, options }) => {
    const args = [];
    if (options.json) args.push("--json");
    if (options.strict) args.push("--strict");
    if (options.unit) args.push("--unit", String(options.unit));
    return runScript(
      repoRoot,
      "packages/academorix/cli/src/core/scripts/structure/repo-layout-check.script.mjs",
      args,
    );
  },
});
