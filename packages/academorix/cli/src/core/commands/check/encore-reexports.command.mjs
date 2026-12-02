// Academorix file contract:
// Purpose: `academorix check encore-reexports`: fail on any re-export of an Encore resource (Bucket, Topic, SQLDatabase,
//          CacheCluster or keyspace, secret); a resource is imported from the file that declares it (ACA-2958 C1).
// Boundary: passes through to packages/academorix/cli/src/core/scripts/check/check-encore-reexports.script.mjs; exits with its code.
// Runtime: node
// Governing contract: services/AGENTS.md (Encore resources)
import { defineCommand } from "../../functions/define-command.function.mjs";
import { runScript } from "../../functions/run-script.function.mjs";

export default defineCommand({
  group: "check",
  name: "encore-reexports",
  summary: "fail on a re-export of an Encore resource; import it from the file that declares it",
  run: ({ repoRoot }) =>
    runScript(
      repoRoot,
      "packages/academorix/cli/src/core/scripts/check/check-encore-reexports.script.mjs",
      ["--root", repoRoot],
    ),
});
