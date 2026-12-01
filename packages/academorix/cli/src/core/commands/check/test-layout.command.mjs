// Academorix file contract:
// Purpose: `academorix check test-layout`: the test layout guard (ACA-2958): no test outside `__tests__/`, no `.spec` file, no root `tests/`.
// Boundary: passes through to packages/academorix/cli/src/core/scripts/ci/test-layout.script.mjs; exits with its code.
// Runtime: node
// Governing contract: apps/academorix/help/src/internal/standards/repo-layout.md section 7
import { defineCommand } from "#core/functions/define-command.function.mjs";
import { runScript } from "#core/functions/run-script.function.mjs";

export default defineCommand({
  group: "check",
  name: "test-layout",
  summary: "fail on a test outside __tests__/, any .spec file or a root tests/ folder",
  options: {
    json: { type: "boolean", summary: "print every finding as JSON" },
  },
  run: ({ repoRoot, options }) =>
    runScript(
      repoRoot,
      "packages/academorix/cli/src/core/scripts/ci/test-layout.script.mjs",
      options.json ? ["--json"] : [],
    ),
});
