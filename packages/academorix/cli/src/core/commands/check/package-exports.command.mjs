// Academorix file contract:
// Purpose: `academorix check package-exports`: fail when a package.json `exports` target points at nothing (ACA-2958).
// Boundary: read-only; every package.json under packages/, apps/, services/ and tools/. A source or asset target must exist; a dist/ target must be built by an entry of the package's tsdown config (dist is not committed).
// Runtime: node
// Governing contract: packages/academorix/cli/AGENTS.md
import {
  packageJsonFiles,
  scanPackageExports,
} from "../../check/functions/package-exports.function.mjs";
import { defineCommand } from "../../functions/define-command.function.mjs";

export default defineCommand({
  group: "check",
  name: "package-exports",
  summary:
    "fail when a package.json exports target is missing (source file) or built by no tsdown entry (dist target), ACA-2958",
  run: ({ repoRoot, io }) => {
    const findings = scanPackageExports(repoRoot);
    if (findings.length === 0) {
      io.out(
        `package-exports: ${packageJsonFiles(repoRoot).length} package.json file(s), every exports target resolves`,
      );
      return 0;
    }
    for (const f of findings) io.err(`${f.package}: [${f.rule}] ${f.message}`);
    io.err(
      `package-exports: ${findings.length} finding(s). Point the export at the file's real path (or the entry that builds it), or remove the export when nothing imports it.`,
    );
    return 1;
  },
});
