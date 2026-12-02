// Academorix file contract:
// Purpose: `academorix check service-data-imports`: fail when a service's non-test code imports another service's
//          database code or generated audit publisher; a service uses its own (ACA-2958 C2).
// Boundary: passes through to packages/academorix/cli/src/core/scripts/check/check-service-data-imports.script.mjs; exits with its code.
// Runtime: node
// Governing contract: services/AGENTS.md (one database per service)
import { defineCommand } from "../../functions/define-command.function.mjs";
import { runScript } from "../../functions/run-script.function.mjs";

export default defineCommand({
  group: "check",
  name: "service-data-imports",
  summary: "fail when a service imports another service's database code or audit publisher",
  run: ({ repoRoot }) =>
    runScript(
      repoRoot,
      "packages/academorix/cli/src/core/scripts/check/check-service-data-imports.script.mjs",
      ["--root", repoRoot],
    ),
});
